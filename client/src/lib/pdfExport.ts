/**
 * PDF export: solver steps + matrices + force diagrams
 * Uses jsPDF for client-side PDF generation
 * Renders M/Q/N diagrams to offscreen canvas, then embeds as images
 */

import { jsPDF } from 'jspdf';
import { ROBOTO_REGULAR, ROBOTO_BOLD } from './robotoFont';
import type {
  FrameModel, FrameNode, FrameElement, SolverResult,
  SolverLogEntry, ElementResults, ViewState,
} from './types';

// ─── Colors ───
const C = {
  primary: '#1a1a2e',
  accent: '#01696F',
  muted: '#6b7280',
  border: '#d1d5db',
  bgSection: '#f3f4f6',
  momentDiag: '#dc2626',
  shearDiag: '#2563eb',
  axialDiag: '#059669',
  element: '#374151',
  node: '#1f2937',
  support: '#059669',
  loadArrow: '#dc2626',
  reaction: '#ea580c',
};

// ─── Helpers ───
function fmtNum(v: number, decimals = 4): string {
  if (Math.abs(v) < 1e-10) return '0';
  if (Math.abs(v) > 1e6) return v.toExponential(3);
  if (Math.abs(v) < 0.01) return v.toExponential(3);
  return v.toFixed(decimals);
}

// ─── Offscreen canvas rendering ───
function computeViewForModel(model: FrameModel, canvasW: number, canvasH: number): ViewState {
  if (model.nodes.length === 0) return { offsetX: canvasW / 2, offsetY: canvasH / 2, scale: 60 };

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const n of model.nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y);
  }

  const rangeX = maxX - minX || 1;
  const rangeY = maxY - minY || 1;
  const margin = 80;
  const scaleX = (canvasW - 2 * margin) / rangeX;
  const scaleY = (canvasH - 2 * margin) / rangeY;
  const scale = Math.min(scaleX, scaleY, 120);

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  return {
    offsetX: canvasW / 2 - cx * scale,
    offsetY: canvasH / 2 + cy * scale,
    scale,
  };
}

function w2s(wx: number, wy: number, view: ViewState) {
  return { x: view.offsetX + wx * view.scale, y: view.offsetY - wy * view.scale };
}

function drawFrameStructure(
  ctx: CanvasRenderingContext2D, model: FrameModel, view: ViewState,
) {
  // Elements
  ctx.strokeStyle = C.element;
  ctx.lineWidth = 2.5;
  for (const elem of model.elements) {
    const n1 = model.nodes.find(n => n.id === elem.startNodeId);
    const n2 = model.nodes.find(n => n.id === elem.endNodeId);
    if (!n1 || !n2) continue;
    const s1 = w2s(n1.x, n1.y, view);
    const s2 = w2s(n2.x, n2.y, view);
    ctx.beginPath();
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
    ctx.stroke();

    // Element label
    if (elem.label) {
      const mx = (s1.x + s2.x) / 2;
      const my = (s1.y + s2.y) / 2;
      ctx.fillStyle = C.muted;
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(elem.label, mx, my - 8);
    }
  }

  // Supports
  for (const node of model.nodes) {
    drawSupportPdf(ctx, node, view);
  }

  // Nodes
  for (const node of model.nodes) {
    const s = w2s(node.x, node.y, view);
    ctx.fillStyle = C.node;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
    ctx.fill();

    if (node.label) {
      ctx.fillStyle = C.primary;
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(node.label, s.x + 9, s.y - 9);
    }
  }
}

function drawSupportPdf(ctx: CanvasRenderingContext2D, node: FrameNode, view: ViewState) {
  const s = w2s(node.x, node.y, view);
  ctx.strokeStyle = C.support;
  ctx.lineWidth = 2;
  const sz = 14;

  if (node.support === 'fixed') {
    ctx.beginPath();
    ctx.moveTo(s.x - sz, s.y); ctx.lineTo(s.x - sz, s.y + sz); ctx.stroke();
    for (let i = 0; i <= 4; i++) {
      const yy = s.y + i * sz / 4;
      ctx.beginPath(); ctx.moveTo(s.x - sz, yy); ctx.lineTo(s.x - sz - 6, yy + 6); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(s.x - sz, s.y); ctx.lineTo(s.x, s.y); ctx.stroke();
  } else if (node.support === 'pinned') {
    ctx.beginPath();
    ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - sz / 2, s.y + sz); ctx.lineTo(s.x + sz / 2, s.y + sz);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(s.x - sz / 2 - 4, s.y + sz); ctx.lineTo(s.x + sz / 2 + 4, s.y + sz); ctx.stroke();
  } else if (node.support === 'roller_x') {
    ctx.beginPath();
    ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - sz / 2, s.y + sz * 0.7); ctx.lineTo(s.x + sz / 2, s.y + sz * 0.7);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath();
    ctx.arc(s.x - 4, s.y + sz * 0.7 + 4, 3, 0, Math.PI * 2);
    ctx.arc(s.x + 4, s.y + sz * 0.7 + 4, 3, 0, Math.PI * 2);
    ctx.stroke();
  } else if (node.support === 'roller_y') {
    ctx.beginPath();
    ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + sz * 0.7, s.y - sz / 2); ctx.lineTo(s.x + sz * 0.7, s.y + sz / 2);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath();
    ctx.arc(s.x + sz * 0.7 + 4, s.y - 4, 3, 0, Math.PI * 2);
    ctx.arc(s.x + sz * 0.7 + 4, s.y + 4, 3, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawDiagramPdf(
  ctx: CanvasRenderingContext2D, type: 'M' | 'Q' | 'N',
  result: SolverResult, model: FrameModel, view: ViewState,
  color: string, diagScale: number = 1,
) {
  for (const er of result.elementResults) {
    const elem = model.elements.find(e => e.id === er.elementId);
    if (!elem) continue;
    const n1 = model.nodes.find(n => n.id === elem.startNodeId);
    const n2 = model.nodes.find(n => n.id === elem.endNodeId);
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
    const pixScale = diagScale * 60 / maxVal;

    // Filled polygon
    ctx.fillStyle = color + '20';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;

    ctx.beginPath();
    const startScr = w2s(n1.x, n1.y, view);
    ctx.moveTo(startScr.x, startScr.y);

    for (let i = 0; i < values.length; i++) {
      const t = er.stations[i] / L;
      const wx = n1.x + dx * t;
      const wy = n1.y + dy * t;
      const scr = w2s(wx, wy, view);
      const offset = values[i] * pixScale;
      const sign = type === 'M' ? -1 : 1;
      ctx.lineTo(scr.x + nx * offset * sign, scr.y - ny * offset * sign);
    }

    const endScr = w2s(n2.x, n2.y, view);
    ctx.lineTo(endScr.x, endScr.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Peak value label
    let maxI = 0;
    for (let i = 1; i < values.length; i++) {
      if (Math.abs(values[i]) > Math.abs(values[maxI])) maxI = i;
    }
    if (Math.abs(values[maxI]) > 1e-3) {
      const t = er.stations[maxI] / L;
      const wx = n1.x + dx * t;
      const wy = n1.y + dy * t;
      const scr = w2s(wx, wy, view);
      const offset = values[maxI] * pixScale;
      const sign = type === 'M' ? -1 : 1;
      const textX = scr.x + nx * offset * sign;
      const textY = scr.y - ny * offset * sign;

      ctx.fillStyle = color;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';

      let label: string;
      if (type === 'M') label = `${(values[maxI] / 1000).toFixed(2)} kN·m`;
      else label = `${(values[maxI] / 1000).toFixed(2)} kN`;
      ctx.fillText(label, textX, textY - 4);
    }
  }
}

function renderDiagramImage(
  model: FrameModel, result: SolverResult,
  type: 'M' | 'Q' | 'N', color: string,
  width: number, height: number,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width * 2; // 2x for retina
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  // White bg
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const view = computeViewForModel(model, width, height);

  drawFrameStructure(ctx, model, view);
  drawDiagramPdf(ctx, type, result, model, view, color);

  return canvas.toDataURL('image/png');
}

function renderStructureImage(
  model: FrameModel, result: SolverResult,
  width: number, height: number,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const view = computeViewForModel(model, width, height);
  drawFrameStructure(ctx, model, view);

  // Reactions
  ctx.strokeStyle = C.reaction;
  ctx.fillStyle = C.reaction;
  ctx.lineWidth = 2;
  ctx.font = 'bold 11px sans-serif';

  for (const r of result.reactions) {
    const node = model.nodes.find(n => n.id === r.nodeId);
    if (!node) continue;
    const scr = w2s(node.x, node.y, view);
    const arrowLen = 35;

    if (Math.abs(r.Rx) > 1) {
      const dir = r.Rx > 0 ? 1 : -1;
      const ex = scr.x - dir * arrowLen;
      ctx.beginPath(); ctx.moveTo(ex, scr.y); ctx.lineTo(scr.x, scr.y); ctx.stroke();
      drawArrowheadPdf(ctx, ex, scr.y, scr.x, scr.y, 7);
      ctx.textAlign = dir > 0 ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${(r.Rx / 1000).toFixed(2)} kN`, ex - dir * 4, scr.y);
    }
    if (Math.abs(r.Ry) > 1) {
      const dir = r.Ry > 0 ? -1 : 1;
      const ey = scr.y - dir * arrowLen;
      ctx.beginPath(); ctx.moveTo(scr.x, ey); ctx.lineTo(scr.x, scr.y); ctx.stroke();
      drawArrowheadPdf(ctx, scr.x, ey, scr.x, scr.y, 7);
      ctx.textAlign = 'center';
      ctx.textBaseline = dir > 0 ? 'top' : 'bottom';
      ctx.fillText(`${(r.Ry / 1000).toFixed(2)} kN`, scr.x, ey - dir * 4);
    }
    if (Math.abs(r.Rm) > 1) {
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`M=${(r.Rm / 1000).toFixed(2)} kN·m`, scr.x + 20, scr.y + 20);
      ctx.font = 'bold 11px sans-serif';
    }
  }

  return canvas.toDataURL('image/png');
}

function drawArrowheadPdf(
  ctx: CanvasRenderingContext2D,
  fromX: number, fromY: number, toX: number, toY: number, size: number,
) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - size * Math.cos(angle - 0.4), toY - size * Math.sin(angle - 0.4));
  ctx.lineTo(toX - size * Math.cos(angle + 0.4), toY - size * Math.sin(angle + 0.4));
  ctx.closePath();
  ctx.fill();
}

// ─── PDF Generation ───
export function generatePdf(model: FrameModel, result: SolverResult) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Register Roboto font with Cyrillic support
  doc.addFileToVFS('Roboto-Regular.ttf', ROBOTO_REGULAR);
  doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
  doc.addFileToVFS('Roboto-Bold.ttf', ROBOTO_BOLD);
  doc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold');
  doc.setFont('Roboto', 'normal');
  const W = 210;
  const H = 297;
  const ML = 15; // margin left
  const MR = 15;
  const MT = 15;
  const contentW = W - ML - MR;
  let y = MT;

  // State
  let pageNum = 1;

  function checkPage(needed: number) {
    if (y + needed > H - 20) {
      addFooter();
      doc.addPage();
      pageNum++;
      y = MT;
    }
  }

  function addFooter() {
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(`FrameSolver — Расчёт методом перемещений`, ML, H - 8);
    doc.text(`Стр. ${pageNum}`, W - MR, H - 8, { align: 'right' });
  }

  // ─── Title page ───
  doc.setFontSize(22);
  doc.setTextColor(26, 26, 46);
  doc.text('Протокол расчёта', ML, y + 10);
  y += 16;

  doc.setFontSize(12);
  doc.setTextColor(107, 114, 128);
  doc.text('Рамная конструкция — Метод перемещений (DSM)', ML, y);
  y += 6;

  const now = new Date();
  doc.setFontSize(9);
  doc.text(`Дата: ${now.toLocaleDateString('ru-RU')} ${now.toLocaleTimeString('ru-RU')}`, ML, y);
  y += 4;
  doc.text(`Степень стат. неопределимости: ${result.degreeOfIndeterminacy}`, ML, y);
  y += 8;

  // Separator
  doc.setDrawColor(209, 213, 219);
  doc.setLineWidth(0.3);
  doc.line(ML, y, W - MR, y);
  y += 6;

  // ─── 1. Structure image with reactions ───
  doc.setFontSize(13);
  doc.setTextColor(26, 26, 46);
  doc.text('1. Расчётная схема с реакциями опор', ML, y);
  y += 5;

  const imgW = contentW;
  const imgH = 70;
  const structImg = renderStructureImage(model, result, imgW * 4, imgH * 4);
  doc.addImage(structImg, 'PNG', ML, y, imgW, imgH);
  y += imgH + 6;

  // ─── 2. Input data summary ───
  checkPage(30);
  doc.setFontSize(13);
  doc.setTextColor(26, 26, 46);
  doc.text('2. Исходные данные', ML, y);
  y += 6;

  // Nodes table
  doc.setFontSize(9);
  doc.setTextColor(80);
  doc.text('Узлы:', ML, y);
  y += 4;

  const supportNames: Record<string, string> = {
    free: 'Свободный', pinned: 'Шарнирная', roller_x: 'Катковая (X)',
    roller_y: 'Катковая (Y)', fixed: 'Заделка',
  };

  // Table header
  doc.setFillColor(243, 244, 246);
  doc.rect(ML, y - 3, contentW, 5, 'F');
  doc.setFontSize(8);
  doc.setTextColor(60);
  doc.setFont('Roboto', 'bold');
  doc.text('Узел', ML + 2, y);
  doc.text('X (м)', ML + 25, y);
  doc.text('Y (м)', ML + 50, y);
  doc.text('Опора', ML + 75, y);
  y += 5;

  doc.setFont('Roboto', 'normal');
  doc.setTextColor(30);
  for (const n of model.nodes) {
    doc.text(n.label || n.id, ML + 2, y);
    doc.text(n.x.toFixed(2), ML + 25, y);
    doc.text(n.y.toFixed(2), ML + 50, y);
    doc.text(supportNames[n.support] || n.support, ML + 75, y);
    y += 4;
  }
  y += 3;

  // Elements table
  checkPage(20);
  doc.setTextColor(80);
  doc.setFontSize(9);
  doc.text('Стержни:', ML, y);
  y += 4;

  doc.setFillColor(243, 244, 246);
  doc.rect(ML, y - 3, contentW, 5, 'F');
  doc.setFontSize(8);
  doc.setTextColor(60);
  doc.setFont('Roboto', 'bold');
  doc.text('№', ML + 2, y);
  doc.text('Нач.', ML + 15, y);
  doc.text('Кон.', ML + 30, y);
  doc.text('E (ГПа)', ML + 48, y);
  doc.text('A (см\u00B2)', ML + 75, y);
  doc.text('I (см\u2074)', ML + 100, y);
  doc.text('L (м)', ML + 130, y);
  y += 5;

  doc.setFont('Roboto', 'normal');
  doc.setTextColor(30);
  for (const e of model.elements) {
    const n1 = model.nodes.find(n => n.id === e.startNodeId);
    const n2 = model.nodes.find(n => n.id === e.endNodeId);
    if (!n1 || !n2) continue;
    const dx = n2.x - n1.x;
    const dy = n2.y - n1.y;
    const L = Math.sqrt(dx * dx + dy * dy);

    doc.text(e.label || e.id, ML + 2, y);
    doc.text(n1.label || e.startNodeId, ML + 15, y);
    doc.text(n2.label || e.endNodeId, ML + 30, y);
    doc.text((e.E / 1e9).toFixed(1), ML + 48, y);
    doc.text((e.A * 1e4).toFixed(2), ML + 75, y);
    doc.text((e.I * 1e8).toFixed(2), ML + 100, y);
    doc.text(L.toFixed(3), ML + 130, y);
    y += 4;
  }
  y += 3;

  // Loads
  if (model.loads.length > 0) {
    checkPage(15);
    doc.setTextColor(80);
    doc.setFontSize(9);
    doc.text('Нагрузки:', ML, y);
    y += 4;

    doc.setFontSize(8);
    doc.setTextColor(30);
    for (const l of model.loads) {
      const elem = model.elements.find(e => e.id === l.elementId);
      const eName = elem?.label || l.elementId;
      let desc = '';
      if (l.type === 'concentrated_force')
        desc = `Стержень ${eName}: Сила @ ${(l.position * 100).toFixed(0)}%, Fx=${(l.fx / 1000).toFixed(2)} kN, Fy=${(l.fy / 1000).toFixed(2)} kN`;
      else if (l.type === 'concentrated_moment')
        desc = `Стержень ${eName}: Момент @ ${(l.position * 100).toFixed(0)}%, M=${(l.m / 1000).toFixed(2)} kN\u00b7m`;
      else if (l.type === 'distributed')
        desc = `Стержень ${eName}: Распред. qy=${(l.qyStart / 1000).toFixed(2)}..${(l.qyEnd / 1000).toFixed(2)} kN/м`;
      doc.text(desc, ML + 2, y);
      y += 4;
    }
    y += 3;
  }

  // ─── 3. Solver steps ───
  checkPage(10);
  doc.setDrawColor(209, 213, 219);
  doc.line(ML, y, W - MR, y);
  y += 6;

  doc.setFontSize(13);
  doc.setTextColor(26, 26, 46);
  doc.text('3. Протокол расчёта (шаги солвера)', ML, y);
  y += 7;

  for (const entry of result.log) {
    const isHeading = entry.level === 'heading';
    const isResult = entry.level === 'result';
    const isMatrix = entry.level === 'matrix';
    const isSubstep = entry.level === 'substep';

    // Estimate needed space
    const textLines = doc.splitTextToSize(entry.text, contentW - (isSubstep ? 8 : isHeading ? 0 : 4));
    let needed = textLines.length * 4 + 2;

    if (entry.details) {
      const detailLines = entry.details.split('\n');
      needed += detailLines.length * 3 + 4;
    }

    checkPage(Math.min(needed, 60)); // at least try to keep heading on page

    if (isHeading) {
      y += 2;
      doc.setFillColor(233, 237, 241);
      doc.rect(ML, y - 3.5, contentW, 5.5, 'F');
      doc.setFontSize(9);
      doc.setFont('Roboto', 'bold');
      doc.setTextColor(26, 26, 46);
      doc.text(entry.text, ML + 2, y);
      y += 5;
      doc.setFont('Roboto', 'normal');
    } else if (isResult) {
      doc.setFontSize(8);
      doc.setTextColor(1, 105, 111); // accent
      doc.setFont('Roboto', 'bold');
      const indent = 4;
      for (const line of textLines) {
        doc.text(`\u2713 ${line}`, ML + indent, y);
        y += 3.5;
      }
      doc.setFont('Roboto', 'normal');
    } else {
      doc.setFontSize(8);
      doc.setTextColor(isSubstep ? 100 : 50);
      const indent = isSubstep ? 8 : 4;
      const bullet = isMatrix ? '\u229E ' : isSubstep ? '\u25E6 ' : '\u2022 ';
      for (let i = 0; i < textLines.length; i++) {
        const prefix = i === 0 ? bullet : '  ';
        doc.text(`${prefix}${textLines[i]}`, ML + indent, y);
        y += 3.5;
      }
    }

    // Details block (matrix/vector)
    if (entry.details) {
      checkPage(10);
      y += 1;
      const detailLines = entry.details.split('\n');
      const blockH = detailLines.length * 2.8 + 4;

      // Background box
      doc.setFillColor(248, 249, 250);
      doc.setDrawColor(220, 220, 220);
      doc.setLineWidth(0.2);
      const boxY = y - 2;
      const boxH = Math.min(blockH, H - 25 - y + 2);
      doc.rect(ML + 8, boxY, contentW - 12, boxH, 'FD');

      doc.setFontSize(6.5);
      doc.setTextColor(80);
      doc.setFont('Roboto', 'normal');

      for (const dLine of detailLines) {
        if (y + 3 > H - 20) {
          addFooter();
          doc.addPage();
          pageNum++;
          y = MT;
          // Continue detail block on new page
          doc.setFillColor(248, 249, 250);
          doc.setDrawColor(220, 220, 220);
          doc.setFontSize(6.5);
          doc.setTextColor(80);
          doc.setFont('Roboto', 'normal');
        }
        // Truncate very long lines
        const truncated = dLine.length > 120 ? dLine.slice(0, 117) + '...' : dLine;
        doc.text(truncated, ML + 10, y);
        y += 2.8;
      }

      doc.setFont('Roboto', 'normal');
      y += 2;
    }
  }

  // ─── 4. Results summary ───
  checkPage(30);
  y += 3;
  doc.setDrawColor(209, 213, 219);
  doc.line(ML, y, W - MR, y);
  y += 6;

  doc.setFontSize(13);
  doc.setTextColor(26, 26, 46);
  doc.text('4. Результаты', ML, y);
  y += 7;

  // Reactions table
  doc.setFontSize(9);
  doc.setTextColor(80);
  doc.text('Реакции опор:', ML, y);
  y += 5;

  doc.setFillColor(243, 244, 246);
  doc.rect(ML, y - 3, contentW, 5, 'F');
  doc.setFontSize(8);
  doc.setTextColor(60);
  doc.setFont('Roboto', 'bold');
  doc.text('Узел', ML + 2, y);
  doc.text('Rx (kN)', ML + 35, y);
  doc.text('Ry (kN)', ML + 70, y);
  doc.text('M (kN\u00b7m)', ML + 105, y);
  y += 5;

  doc.setFont('Roboto', 'normal');
  doc.setTextColor(30);
  for (const r of result.reactions) {
    const node = model.nodes.find(n => n.id === r.nodeId);
    checkPage(5);
    doc.text(node?.label || r.nodeId, ML + 2, y);
    doc.text((r.Rx / 1000).toFixed(4), ML + 35, y);
    doc.text((r.Ry / 1000).toFixed(4), ML + 70, y);
    doc.text((r.Rm / 1000).toFixed(4), ML + 105, y);
    y += 4;
  }
  y += 4;

  // Displacements table
  checkPage(20);
  doc.setTextColor(80);
  doc.setFontSize(9);
  doc.text('Перемещения узлов:', ML, y);
  y += 5;

  doc.setFillColor(243, 244, 246);
  doc.rect(ML, y - 3, contentW, 5, 'F');
  doc.setFontSize(8);
  doc.setTextColor(60);
  doc.setFont('Roboto', 'bold');
  doc.text('Узел', ML + 2, y);
  doc.text('\u03B4x (мм)', ML + 35, y);
  doc.text('\u03B4y (мм)', ML + 70, y);
  doc.text('\u03C6 (мрад)', ML + 105, y);
  y += 5;

  doc.setFont('Roboto', 'normal');
  doc.setTextColor(30);
  for (const d of result.displacements) {
    const node = model.nodes.find(n => n.id === d.nodeId);
    checkPage(5);
    doc.text(node?.label || d.nodeId, ML + 2, y);
    doc.text((d.dx * 1000).toFixed(6), ML + 35, y);
    doc.text((d.dy * 1000).toFixed(6), ML + 70, y);
    doc.text((d.phi * 1000).toFixed(6), ML + 105, y);
    y += 4;
  }
  y += 4;

  // Internal forces tables
  for (const er of result.elementResults) {
    const elem = model.elements.find(e => e.id === er.elementId);
    checkPage(25);

    doc.setTextColor(80);
    doc.setFontSize(9);
    doc.text(`Внутренние усилия — Стержень ${elem?.label || er.elementId}:`, ML, y);
    y += 5;

    doc.setFillColor(243, 244, 246);
    doc.rect(ML, y - 3, contentW, 5, 'F');
    doc.setFontSize(8);
    doc.setTextColor(60);
    doc.setFont('Roboto', 'bold');
    doc.text('x (м)', ML + 2, y);
    doc.text('M (kN\u00b7m)', ML + 30, y);
    doc.text('Q (kN)', ML + 70, y);
    doc.text('N (kN)', ML + 110, y);
    y += 5;

    doc.setFont('Roboto', 'normal');
    doc.setTextColor(30);
    for (let i = 0; i < er.stations.length; i++) {
      if (i % 4 === 0 || i === er.stations.length - 1) {
        checkPage(5);
        doc.text(er.stations[i].toFixed(3), ML + 2, y);
        doc.text((er.M[i] / 1000).toFixed(4), ML + 30, y);
        doc.text((er.Q[i] / 1000).toFixed(4), ML + 70, y);
        doc.text((er.N[i] / 1000).toFixed(4), ML + 110, y);
        y += 3.5;
      }
    }
    y += 4;
  }

  // ─── 5. Diagrams ───
  addFooter();
  doc.addPage();
  pageNum++;
  y = MT;

  doc.setFontSize(13);
  doc.setTextColor(26, 26, 46);
  doc.text('5. Эпюры усилий', ML, y);
  y += 6;

  const diagW = contentW;
  const diagH = 68;

  // M diagram
  doc.setFontSize(10);
  doc.setTextColor(220, 38, 38); // red
  doc.text('Эпюра изгибающих моментов (M)', ML, y);
  y += 3;
  const mImg = renderDiagramImage(model, result, 'M', C.momentDiag, diagW * 4, diagH * 4);
  doc.addImage(mImg, 'PNG', ML, y, diagW, diagH);
  y += diagH + 6;

  // Q diagram
  checkPage(diagH + 12);
  doc.setFontSize(10);
  doc.setTextColor(37, 99, 235); // blue
  doc.text('Эпюра поперечных сил (Q)', ML, y);
  y += 3;
  const qImg = renderDiagramImage(model, result, 'Q', C.shearDiag, diagW * 4, diagH * 4);
  doc.addImage(qImg, 'PNG', ML, y, diagW, diagH);
  y += diagH + 6;

  // N diagram
  checkPage(diagH + 12);
  doc.setFontSize(10);
  doc.setTextColor(5, 150, 105); // green
  doc.text('Эпюра продольных сил (N)', ML, y);
  y += 3;
  const nImg = renderDiagramImage(model, result, 'N', C.axialDiag, diagW * 4, diagH * 4);
  doc.addImage(nImg, 'PNG', ML, y, diagW, diagH);
  y += diagH + 6;

  addFooter();

  // Save
  doc.save('frame-solver-report.pdf');
}
