import { useRef, useEffect, useCallback, useState } from 'react';
import { useAppState, useAppDispatch, genId } from '@/lib/store';
import type { FrameNode, FrameElement, ViewState, SupportType } from '@/lib/types';

const COLORS = {
  bg: '#f8f9fa',
  bgDark: '#1a1b1e',
  grid: '#e0e0e0',
  gridDark: '#2d2e32',
  element: '#374151',
  elementDark: '#d1d5db',
  elementSelected: '#2563eb',
  node: '#1f2937',
  nodeDark: '#e5e7eb',
  nodeSelected: '#2563eb',
  support: '#059669',
  momentDiag: '#dc2626',
  shearDiag: '#2563eb',
  axialDiag: '#059669',
  dispDiag: '#8b5cf6',
  reaction: '#ea580c',
  loadArrow: '#dc2626',
  distLoad: '#dc2626',
  momentLoad: '#9333ea',
  text: '#374151',
  textDark: '#d1d5db',
};

export default function FrameCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = useAppState();
  const dispatch = useAppDispatch();
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const check = () => setIsDark(document.documentElement.classList.contains('dark'));
    check();
    const obs = new MutationObserver(check);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  // World <-> Screen transforms
  const worldToScreen = useCallback((wx: number, wy: number, view: ViewState) => {
    return {
      x: view.offsetX + wx * view.scale,
      y: view.offsetY - wy * view.scale, // Y up in world, down on screen
    };
  }, []);

  const screenToWorld = useCallback((sx: number, sy: number, view: ViewState) => {
    return {
      x: (sx - view.offsetX) / view.scale,
      y: -(sy - view.offsetY) / view.scale,
    };
  }, []);

  // Draw everything
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const { view, model, result, showM, showQ, showN, showDisp, showReactions, diagramScale } = state;

    // Clear
    ctx.fillStyle = isDark ? COLORS.bgDark : COLORS.bg;
    ctx.fillRect(0, 0, w, h);

    // Grid
    drawGrid(ctx, w, h, view, isDark);

    // Elements
    for (const elem of model.elements) {
      drawElement(ctx, elem, model.nodes, view, state.selectedElementId === elem.id, isDark);
    }

    // Loads
    for (const load of model.loads) {
      drawLoad(ctx, load, model, view, state.selectedLoadId === load.id, isDark);
    }

    // Diagrams
    if (result?.success) {
      if (showM) drawDiagrams(ctx, 'M', result, model, view, diagramScale, COLORS.momentDiag);
      if (showQ) drawDiagrams(ctx, 'Q', result, model, view, diagramScale, COLORS.shearDiag);
      if (showN) drawDiagrams(ctx, 'N', result, model, view, diagramScale, COLORS.axialDiag);
      if (showDisp) drawDisplacements(ctx, result, model, view, diagramScale);
      if (showReactions) drawReactions(ctx, result, model, view, isDark);
    }

    // Nodes (drawn last, on top)
    for (const node of model.nodes) {
      drawNode(ctx, node, view, state.selectedNodeId === node.id, isDark);
    }

    // Ghost line for add_element tool
    if (state.tool === 'add_element' && state.addElementStartNodeId) {
      const startNode = model.nodes.find(n => n.id === state.addElementStartNodeId);
      if (startNode) {
        const sp = worldToScreen(startNode.x, startNode.y, view);
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = '#9ca3af';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y);
        // Draw to cursor position (stored in a ref or state)
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }, [state, isDark, worldToScreen]);

  // Resize & redraw
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      canvas.width = parent.clientWidth;
      canvas.height = parent.clientHeight;
      draw();
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [draw]);

  useEffect(() => { draw(); }, [draw]);

  // Mouse handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const world = screenToWorld(mx, my, state.view);

    if (state.tool === 'pan' || e.button === 1) {
      setIsDragging(true);
      setDragStart({ x: mx - state.view.offsetX, y: my - state.view.offsetY });
      return;
    }

    if (state.tool === 'add_node') {
      // Snap to 0.5m grid
      const snapX = Math.round(world.x * 2) / 2;
      const snapY = Math.round(world.y * 2) / 2;
      dispatch({
        type: 'ADD_NODE',
        node: { id: genId('n'), x: snapX, y: snapY, support: 'free' },
      });
      return;
    }

    if (state.tool === 'add_element') {
      // Find closest node
      const closest = findClosestNode(mx, my, state.model.nodes, state.view, worldToScreen);
      if (!closest) return;

      if (!state.addElementStartNodeId) {
        dispatch({ type: 'SET_ADD_ELEMENT_START', nodeId: closest.id });
      } else {
        if (closest.id !== state.addElementStartNodeId) {
          dispatch({
            type: 'ADD_ELEMENT',
            element: {
              id: genId('e'),
              startNodeId: state.addElementStartNodeId,
              endNodeId: closest.id,
              E: state.defaultE,
              A: state.defaultA,
              I: state.defaultI,
            },
          });
        }
        dispatch({ type: 'SET_ADD_ELEMENT_START', nodeId: null });
      }
      return;
    }

    if (state.tool === 'select') {
      // Try to select a node
      const closestNode = findClosestNode(mx, my, state.model.nodes, state.view, worldToScreen, 15);
      if (closestNode) {
        dispatch({ type: 'SELECT_NODE', id: closestNode.id });
        return;
      }
      // Try to select an element
      const closestElem = findClosestElement(mx, my, state.model, state.view, worldToScreen, 10);
      if (closestElem) {
        dispatch({ type: 'SELECT_ELEMENT', id: closestElem.id });
        return;
      }
      // Deselect
      dispatch({ type: 'SELECT_NODE', id: null });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    dispatch({
      type: 'SET_VIEW',
      view: {
        offsetX: mx - dragStart.x,
        offsetY: my - dragStart.y,
      },
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
    const newScale = Math.max(10, Math.min(500, state.view.scale * zoomFactor));

    // Zoom towards cursor
    const ratio = newScale / state.view.scale;
    dispatch({
      type: 'SET_VIEW',
      view: {
        scale: newScale,
        offsetX: mx - (mx - state.view.offsetX) * ratio,
        offsetY: my - (my - state.view.offsetY) * ratio,
      },
    });
  };

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full cursor-crosshair"
      data-testid="frame-canvas"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onWheel={handleWheel}
      style={{ display: 'block' }}
    />
  );
}

// ---- Drawing helpers ----

function drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number, view: ViewState, isDark: boolean) {
  ctx.strokeStyle = isDark ? COLORS.gridDark : COLORS.grid;
  ctx.lineWidth = 0.5;

  const step = view.scale; // 1 meter
  let smallStep = step;
  if (step < 30) smallStep = step * 5;
  if (step > 150) smallStep = step / 2;

  const startX = view.offsetX % smallStep;
  const startY = view.offsetY % smallStep;

  ctx.beginPath();
  for (let x = startX; x < w; x += smallStep) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = startY; y < h; y += smallStep) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  // Axes
  ctx.strokeStyle = isDark ? '#4b5563' : '#9ca3af';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(view.offsetX, 0); ctx.lineTo(view.offsetX, h);
  ctx.moveTo(0, view.offsetY); ctx.lineTo(w, view.offsetY);
  ctx.stroke();
}

function drawNode(
  ctx: CanvasRenderingContext2D, node: FrameNode, view: ViewState,
  selected: boolean, isDark: boolean,
) {
  const s = worldToScreenHelper(node.x, node.y, view);
  const r = 5;

  // Draw support first
  drawSupport(ctx, node, view, isDark);

  // Node circle
  ctx.fillStyle = selected ? COLORS.nodeSelected : (isDark ? COLORS.nodeDark : COLORS.node);
  ctx.beginPath();
  ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
  ctx.fill();

  if (selected) {
    ctx.strokeStyle = COLORS.nodeSelected;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r + 3, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Label
  if (node.label) {
    ctx.fillStyle = isDark ? COLORS.textDark : COLORS.text;
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(node.label, s.x + 8, s.y - 8);
  }
}

function drawSupport(ctx: CanvasRenderingContext2D, node: FrameNode, view: ViewState, isDark: boolean) {
  const s = worldToScreenHelper(node.x, node.y, view);
  ctx.strokeStyle = COLORS.support;
  ctx.fillStyle = COLORS.support;
  ctx.lineWidth = 2;
  const sz = 14;

  if (node.support === 'fixed') {
    // Hatched wall
    ctx.beginPath();
    ctx.moveTo(s.x - sz, s.y);
    ctx.lineTo(s.x - sz, s.y + sz);
    ctx.stroke();
    for (let i = 0; i <= 4; i++) {
      const yy = s.y + i * sz / 4;
      ctx.beginPath();
      ctx.moveTo(s.x - sz, yy);
      ctx.lineTo(s.x - sz - 6, yy + 6);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(s.x - sz, s.y);
    ctx.lineTo(s.x, s.y);
    ctx.stroke();
  } else if (node.support === 'pinned') {
    // Triangle
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x - sz / 2, s.y + sz);
    ctx.lineTo(s.x + sz / 2, s.y + sz);
    ctx.closePath();
    ctx.stroke();
    // Ground line
    ctx.beginPath();
    ctx.moveTo(s.x - sz / 2 - 4, s.y + sz);
    ctx.lineTo(s.x + sz / 2 + 4, s.y + sz);
    ctx.stroke();
  } else if (node.support === 'roller_x') {
    // Triangle + circles (rolls in X)
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x - sz / 2, s.y + sz * 0.7);
    ctx.lineTo(s.x + sz / 2, s.y + sz * 0.7);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s.x - 4, s.y + sz * 0.7 + 4, 3, 0, Math.PI * 2);
    ctx.arc(s.x + 4, s.y + sz * 0.7 + 4, 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s.x - sz / 2 - 4, s.y + sz * 0.7 + 8);
    ctx.lineTo(s.x + sz / 2 + 4, s.y + sz * 0.7 + 8);
    ctx.stroke();
  } else if (node.support === 'roller_y') {
    // Same but rotated 90 degrees (rolls in Y)
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x + sz * 0.7, s.y - sz / 2);
    ctx.lineTo(s.x + sz * 0.7, s.y + sz / 2);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s.x + sz * 0.7 + 4, s.y - 4, 3, 0, Math.PI * 2);
    ctx.arc(s.x + sz * 0.7 + 4, s.y + 4, 3, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawElement(
  ctx: CanvasRenderingContext2D, elem: FrameElement,
  nodes: FrameNode[], view: ViewState, selected: boolean, isDark: boolean,
) {
  const n1 = nodes.find(n => n.id === elem.startNodeId);
  const n2 = nodes.find(n => n.id === elem.endNodeId);
  if (!n1 || !n2) return;

  const s1 = worldToScreenHelper(n1.x, n1.y, view);
  const s2 = worldToScreenHelper(n2.x, n2.y, view);

  ctx.strokeStyle = selected ? COLORS.elementSelected : (isDark ? COLORS.elementDark : COLORS.element);
  ctx.lineWidth = selected ? 3 : 2;
  ctx.beginPath();
  ctx.moveTo(s1.x, s1.y);
  ctx.lineTo(s2.x, s2.y);
  ctx.stroke();

  // Element label at midpoint
  if (elem.label) {
    const mx = (s1.x + s2.x) / 2;
    const my = (s1.y + s2.y) / 2;
    ctx.fillStyle = isDark ? '#9ca3af' : '#6b7280';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(elem.label, mx, my - 6);
  }
}

function drawLoad(
  ctx: CanvasRenderingContext2D, load: any, model: any,
  view: ViewState, selected: boolean, isDark: boolean,
) {
  const elem = model.elements.find((e: FrameElement) => e.id === load.elementId);
  if (!elem) return;
  const n1 = model.nodes.find((n: FrameNode) => n.id === elem.startNodeId);
  const n2 = model.nodes.find((n: FrameNode) => n.id === elem.endNodeId);
  if (!n1 || !n2) return;

  const s1 = worldToScreenHelper(n1.x, n1.y, view);
  const s2 = worldToScreenHelper(n2.x, n2.y, view);

  if (load.type === 'concentrated_force') {
    const px = s1.x + (s2.x - s1.x) * load.position;
    const py = s1.y + (s2.y - s1.y) * load.position;
    const mag = Math.sqrt(load.fx * load.fx + load.fy * load.fy);
    if (mag < 1e-6) return;

    const arrowLen = 40;
    // Direction in screen coords (fy is negative going down in world = up on screen)
    const dirX = load.fx / mag;
    const dirY = -load.fy / mag; // flip Y for screen

    ctx.strokeStyle = selected ? COLORS.elementSelected : COLORS.loadArrow;
    ctx.fillStyle = selected ? COLORS.elementSelected : COLORS.loadArrow;
    ctx.lineWidth = 2;

    // Arrow body
    ctx.beginPath();
    ctx.moveTo(px - dirX * arrowLen, py - dirY * arrowLen);
    ctx.lineTo(px, py);
    ctx.stroke();

    // Arrowhead
    drawArrowhead(ctx, px - dirX * arrowLen, py - dirY * arrowLen, px, py, 8);

    // Label
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${(mag / 1000).toFixed(1)} kN`, px - dirX * arrowLen - 5, py - dirY * arrowLen - 10);

  } else if (load.type === 'distributed') {
    const numArrows = 8;
    ctx.strokeStyle = selected ? COLORS.elementSelected : COLORS.distLoad;
    ctx.fillStyle = selected ? COLORS.elementSelected : COLORS.distLoad;
    ctx.lineWidth = 1.5;

    const dx = n2.x - n1.x;
    const dy = n2.y - n1.y;
    const L = Math.sqrt(dx * dx + dy * dy);
    const cos = dx / L;
    const sin = dy / L;
    // Normal direction (perpendicular, pointing "left" of element direction)
    const nx = -sin;
    const ny = cos;

    const maxQ = Math.max(Math.abs(load.qyStart), Math.abs(load.qyEnd), 1);
    const arrowScale = 30 / maxQ;

    // Draw load outline
    ctx.beginPath();
    const startScr = worldToScreenHelper(n1.x, n1.y, view);
    const endScr = worldToScreenHelper(n2.x, n2.y, view);

    // Start point offset
    const q1Len = load.qyStart * arrowScale;
    const q2Len = load.qyEnd * arrowScale;

    ctx.moveTo(startScr.x, startScr.y);
    ctx.lineTo(startScr.x + nx * q1Len * view.scale / 80, startScr.y - ny * q1Len * view.scale / 80);
    ctx.lineTo(endScr.x + nx * q2Len * view.scale / 80, endScr.y - ny * q2Len * view.scale / 80);
    ctx.lineTo(endScr.x, endScr.y);
    ctx.strokeStyle = selected ? COLORS.elementSelected : COLORS.distLoad;
    ctx.stroke();

    // Arrows
    for (let i = 0; i <= numArrows; i++) {
      const t = i / numArrows;
      const qy = load.qyStart + (load.qyEnd - load.qyStart) * t;
      const arrowLen = qy * arrowScale;

      const wx = n1.x + (n2.x - n1.x) * t;
      const wy = n1.y + (n2.y - n1.y) * t;
      const base = worldToScreenHelper(wx, wy, view);
      const tipX = base.x + nx * arrowLen * view.scale / 80;
      const tipY = base.y - ny * arrowLen * view.scale / 80;

      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(base.x, base.y);
      ctx.stroke();

      if (Math.abs(arrowLen) > 3) {
        drawArrowhead(ctx, tipX, tipY, base.x, base.y, 5);
      }
    }

    // Label
    const midX = (s1.x + s2.x) / 2;
    const midY = (s1.y + s2.y) / 2;
    const labelOffset = Math.max(Math.abs(q1Len), Math.abs(q2Len)) * view.scale / 80 + 12;
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `q=${(load.qyStart / 1000).toFixed(1)}..${(load.qyEnd / 1000).toFixed(1)} kN/m`,
      midX + nx * labelOffset,
      midY - ny * labelOffset,
    );

  } else if (load.type === 'concentrated_moment') {
    const px = s1.x + (s2.x - s1.x) * load.position;
    const py = s1.y + (s2.y - s1.y) * load.position;

    ctx.strokeStyle = selected ? COLORS.elementSelected : COLORS.momentLoad;
    ctx.fillStyle = selected ? COLORS.elementSelected : COLORS.momentLoad;
    ctx.lineWidth = 2;

    // Curved arrow
    const r = 16;
    const startAngle = -Math.PI * 0.8;
    const endAngle = Math.PI * 0.4;
    const ccw = load.m < 0;

    ctx.beginPath();
    ctx.arc(px, py, r, startAngle, endAngle, ccw);
    ctx.stroke();

    // Arrowhead at end of arc
    const endX = px + r * Math.cos(endAngle);
    const endY = py + r * Math.sin(endAngle);
    const tangentAngle = endAngle + (ccw ? -Math.PI / 2 : Math.PI / 2);
    const ahX = endX + 6 * Math.cos(tangentAngle);
    const ahY = endY + 6 * Math.sin(tangentAngle);
    drawArrowhead(ctx, ahX, ahY, endX, endY, 6);

    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`M=${(load.m / 1000).toFixed(1)} kN·m`, px, py - r - 6);
  }
}

function drawDiagrams(
  ctx: CanvasRenderingContext2D, type: 'M' | 'Q' | 'N',
  result: any, model: any, view: ViewState,
  diagScale: number, color: string,
) {
  for (const er of result.elementResults) {
    const elem = model.elements.find((e: FrameElement) => e.id === er.elementId);
    if (!elem) continue;
    const n1 = model.nodes.find((n: FrameNode) => n.id === elem.startNodeId);
    const n2 = model.nodes.find((n: FrameNode) => n.id === elem.endNodeId);
    if (!n1 || !n2) continue;

    const dx = n2.x - n1.x;
    const dy = n2.y - n1.y;
    const L = Math.sqrt(dx * dx + dy * dy);
    const cos = dx / L;
    const sin = dy / L;
    const nx = -sin;
    const ny = cos;

    const values = er[type] as number[];
    const maxVal = Math.max(...values.map(Math.abs), 1);
    const pixScale = diagScale * 60 / maxVal; // 60px at max

    ctx.fillStyle = color + '20';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;

    // Draw filled polygon
    ctx.beginPath();
    const startScr = worldToScreenHelper(n1.x, n1.y, view);
    ctx.moveTo(startScr.x, startScr.y);

    for (let i = 0; i < values.length; i++) {
      const t = er.stations[i] / L;
      const wx = n1.x + dx * t;
      const wy = n1.y + dy * t;
      const scr = worldToScreenHelper(wx, wy, view);

      const offset = values[i] * pixScale;
      // For M diagram, draw on tension side (flip sign for conventional display)
      const sign = type === 'M' ? -1 : 1;
      ctx.lineTo(scr.x + nx * offset * sign, scr.y - ny * offset * sign);
    }

    const endScr = worldToScreenHelper(n2.x, n2.y, view);
    ctx.lineTo(endScr.x, endScr.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Peak values
    let maxI = 0;
    for (let i = 1; i < values.length; i++) {
      if (Math.abs(values[i]) > Math.abs(values[maxI])) maxI = i;
    }
    if (Math.abs(values[maxI]) > 1e-3) {
      const t = er.stations[maxI] / L;
      const wx = n1.x + dx * t;
      const wy = n1.y + dy * t;
      const scr = worldToScreenHelper(wx, wy, view);
      const offset = values[maxI] * pixScale;
      const sign = type === 'M' ? -1 : 1;
      const textX = scr.x + nx * offset * sign;
      const textY = scr.y - ny * offset * sign;

      ctx.fillStyle = color;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';

      let displayVal: string;
      if (type === 'M') {
        displayVal = `${(values[maxI] / 1000).toFixed(2)} kN·m`;
      } else if (type === 'Q') {
        displayVal = `${(values[maxI] / 1000).toFixed(2)} kN`;
      } else {
        displayVal = `${(values[maxI] / 1000).toFixed(2)} kN`;
      }
      ctx.fillText(displayVal, textX, textY - 4);
    }
  }
}

function drawDisplacements(
  ctx: CanvasRenderingContext2D, result: any,
  model: any, view: ViewState, diagScale: number,
) {
  ctx.strokeStyle = COLORS.dispDiag;
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 4]);

  const maxDisp = Math.max(
    ...result.displacements.map((d: any) =>
      Math.sqrt(d.dx * d.dx + d.dy * d.dy)
    ),
    1e-10,
  );
  const dispScale = diagScale * 40 / maxDisp;

  // Draw deformed shape
  for (const elem of model.elements) {
    const n1 = model.nodes.find((n: FrameNode) => n.id === elem.startNodeId);
    const n2 = model.nodes.find((n: FrameNode) => n.id === elem.endNodeId);
    if (!n1 || !n2) continue;

    const d1 = result.displacements.find((d: any) => d.nodeId === n1.id);
    const d2 = result.displacements.find((d: any) => d.nodeId === n2.id);
    if (!d1 || !d2) continue;

    const s1 = worldToScreenHelper(n1.x + d1.dx * dispScale, n1.y + d1.dy * dispScale, view);
    const s2 = worldToScreenHelper(n2.x + d2.dx * dispScale, n2.y + d2.dy * dispScale, view);

    ctx.beginPath();
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
    ctx.stroke();
  }

  ctx.setLineDash([]);
}

function drawReactions(
  ctx: CanvasRenderingContext2D, result: any,
  model: any, view: ViewState, isDark: boolean,
) {
  for (const r of result.reactions) {
    const node = model.nodes.find((n: FrameNode) => n.id === r.nodeId);
    if (!node) continue;
    const scr = worldToScreenHelper(node.x, node.y, view);

    ctx.strokeStyle = COLORS.reaction;
    ctx.fillStyle = COLORS.reaction;
    ctx.lineWidth = 2;
    ctx.font = 'bold 11px sans-serif';

    const arrowLen = 35;

    // Rx
    if (Math.abs(r.Rx) > 1) {
      const dir = r.Rx > 0 ? 1 : -1;
      const ex = scr.x - dir * arrowLen;
      drawArrowLine(ctx, ex, scr.y, scr.x, scr.y, 7);
      ctx.textAlign = dir > 0 ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${(r.Rx / 1000).toFixed(2)} kN`, ex - dir * 4, scr.y);
    }

    // Ry
    if (Math.abs(r.Ry) > 1) {
      const dir = r.Ry > 0 ? -1 : 1; // screen Y is inverted
      const ey = scr.y - dir * arrowLen;
      drawArrowLine(ctx, scr.x, ey, scr.x, scr.y, 7);
      ctx.textAlign = 'center';
      ctx.textBaseline = dir > 0 ? 'top' : 'bottom';
      ctx.fillText(`${(r.Ry / 1000).toFixed(2)} kN`, scr.x, ey - dir * 4);
    }

    // Rm
    if (Math.abs(r.Rm) > 1) {
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`M=${(r.Rm / 1000).toFixed(2)} kN·m`, scr.x + 20, scr.y + 20);
    }
  }
}

function drawArrowhead(ctx: CanvasRenderingContext2D, fromX: number, fromY: number, toX: number, toY: number, size: number) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - size * Math.cos(angle - 0.4), toY - size * Math.sin(angle - 0.4));
  ctx.lineTo(toX - size * Math.cos(angle + 0.4), toY - size * Math.sin(angle + 0.4));
  ctx.closePath();
  ctx.fill();
}

function drawArrowLine(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, headSize: number) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  drawArrowhead(ctx, x1, y1, x2, y2, headSize);
}

function worldToScreenHelper(wx: number, wy: number, view: ViewState) {
  return {
    x: view.offsetX + wx * view.scale,
    y: view.offsetY - wy * view.scale,
  };
}

function findClosestNode(
  sx: number, sy: number, nodes: FrameNode[], view: ViewState,
  w2s: (wx: number, wy: number, v: ViewState) => { x: number; y: number },
  maxDist: number = 20,
): FrameNode | null {
  let closest: FrameNode | null = null;
  let minDist = maxDist;
  for (const node of nodes) {
    const scr = w2s(node.x, node.y, view);
    const d = Math.sqrt((sx - scr.x) ** 2 + (sy - scr.y) ** 2);
    if (d < minDist) {
      minDist = d;
      closest = node;
    }
  }
  return closest;
}

function findClosestElement(
  sx: number, sy: number, model: any, view: ViewState,
  w2s: (wx: number, wy: number, v: ViewState) => { x: number; y: number },
  maxDist: number = 10,
): FrameElement | null {
  let closest: FrameElement | null = null;
  let minDist = maxDist;

  for (const elem of model.elements) {
    const n1 = model.nodes.find((n: FrameNode) => n.id === elem.startNodeId);
    const n2 = model.nodes.find((n: FrameNode) => n.id === elem.endNodeId);
    if (!n1 || !n2) continue;

    const s1 = w2s(n1.x, n1.y, view);
    const s2 = w2s(n2.x, n2.y, view);

    const d = distPointToSegment(sx, sy, s1.x, s1.y, s2.x, s2.y);
    if (d < minDist) {
      minDist = d;
      closest = elem;
    }
  }
  return closest;
}

function distPointToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-10) return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2);
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.sqrt((px - projX) ** 2 + (py - projY) ** 2);
}
