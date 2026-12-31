/**
 * Direct Stiffness Method solver for 2D frames
 * Handles statically indeterminate structures naturally
 * Each node has 3 DOFs: dx, dy, rotation
 * Now with step-by-step logging
 *
 * Sign convention for loads (same axes as displacements and reactions):
 *   - fx, fy: global axes, positive along +X / +Y (Y is up, so gravity is fy < 0)
 *   - qx, qy: local element axes, positive along local +x / +y
 *   - m: positive counter-clockwise
 */

import type {
  FrameModel, FrameNode, FrameElement, Load,
  SolverResult, ElementResults, NodeDisplacement, Reaction,
  SupportType, SolverLogEntry, LogLevel,
} from './types';

// ---- Logger ----
class SolverLogger {
  entries: SolverLogEntry[] = [];
  private t0 = performance.now();

  add(level: LogLevel, text: string, details?: string) {
    this.entries.push({
      level,
      text,
      details: details || undefined,
      timestamp: Math.round(performance.now() - this.t0),
    });
  }

  heading(text: string) { this.add('heading', text); }
  step(text: string, details?: string) { this.add('step', text, details); }
  substep(text: string, details?: string) { this.add('substep', text, details); }
  matrix(text: string, details: string) { this.add('matrix', text, details); }
  info(text: string, details?: string) { this.add('info', text, details); }
  result(text: string, details?: string) { this.add('result', text, details); }
}

function fmtNum(v: number, decimals = 4): string {
  if (Math.abs(v) < 1e-10) return '0';
  if (Math.abs(v) > 1e6) return v.toExponential(3);
  if (Math.abs(v) < 0.01) return v.toExponential(3);
  return v.toFixed(decimals);
}

function fmtVec(v: number[], labels?: string[]): string {
  return v.map((val, i) => {
    const label = labels ? labels[i] : `[${i}]`;
    return `  ${label} = ${fmtNum(val)}`;
  }).join('\n');
}

function fmtMatrix6x6(m: number[][], labels: string[]): string {
  const header = '       ' + labels.map(l => l.padStart(12)).join('');
  const rows = m.map((row, i) =>
    labels[i].padStart(6) + ' ' + row.map(v => fmtNum(v, 2).padStart(12)).join('')
  );
  return header + '\n' + rows.join('\n');
}

function supportName(s: SupportType): string {
  const names: Record<SupportType, string> = {
    free: 'Свободный',
    pinned: 'Шарнирная',
    roller_x: 'Катковая (X)',
    roller_y: 'Катковая (Y)',
    fixed: 'Заделка',
  };
  return names[s] || s;
}

function dofLabel(nodeLabel: string, component: number): string {
  const comp = ['dx', 'dy', 'φ'][component % 3];
  return `${nodeLabel}.${comp}`;
}

// ---- Matrix utilities ----
type Matrix = number[][];

function zeros(r: number, c: number): Matrix {
  return Array.from({ length: r }, () => new Array(c).fill(0));
}

function zerosVec(n: number): number[] {
  return new Array(n).fill(0);
}

function matMul(A: Matrix, B: Matrix): Matrix {
  const m = A.length, n = B[0].length, p = B.length;
  const C = zeros(m, n);
  for (let i = 0; i < m; i++)
    for (let j = 0; j < n; j++)
      for (let k = 0; k < p; k++)
        C[i][j] += A[i][k] * B[k][j];
  return C;
}

function matVecMul(A: Matrix, v: number[]): number[] {
  const m = A.length;
  const r = zerosVec(m);
  for (let i = 0; i < m; i++)
    for (let j = 0; j < v.length; j++)
      r[i] += A[i][j] * v[j];
  return r;
}

function transpose(A: Matrix): Matrix {
  const m = A.length, n = A[0].length;
  const T = zeros(n, m);
  for (let i = 0; i < m; i++)
    for (let j = 0; j < n; j++)
      T[j][i] = A[i][j];
  return T;
}

// Solve Ax = b using Gaussian elimination with partial pivoting
function solveLinear(A: Matrix, b: number[]): number[] | null {
  const n = A.length;
  const aug: number[][] = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(aug[row][col]) > maxVal) {
        maxVal = Math.abs(aug[row][col]);
        maxRow = row;
      }
    }
    if (maxVal < 1e-14) return null;

    [aug[col], aug[maxRow]] = [aug[maxRow], aug[col]];

    const pivot = aug[col][col];
    for (let j = col; j <= n; j++) aug[col][j] /= pivot;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = aug[row][col];
      for (let j = col; j <= n; j++) {
        aug[row][j] -= factor * aug[col][j];
      }
    }
  }

  return aug.map(row => row[n]);
}

// ---- Element stiffness in local coords (6x6) ----
function localStiffness(E: number, A: number, I: number, L: number): Matrix {
  const ea = E * A / L;
  const ei = E * I;
  const k = zeros(6, 6);

  k[0][0] = ea; k[0][3] = -ea;
  k[3][0] = -ea; k[3][3] = ea;

  const c1 = 12 * ei / (L * L * L);
  const c2 = 6 * ei / (L * L);
  const c3 = 4 * ei / L;
  const c4 = 2 * ei / L;

  k[1][1] = c1; k[1][2] = c2; k[1][4] = -c1; k[1][5] = c2;
  k[2][1] = c2; k[2][2] = c3; k[2][4] = -c2; k[2][5] = c4;
  k[4][1] = -c1; k[4][2] = -c2; k[4][4] = c1; k[4][5] = -c2;
  k[5][1] = c2; k[5][2] = c4; k[5][4] = -c2; k[5][5] = c3;

  return k;
}

// ---- Transformation matrix T (6x6) ----
function transformationMatrix(cos: number, sin: number): Matrix {
  const T = zeros(6, 6);
  T[0][0] = cos;  T[0][1] = sin;
  T[1][0] = -sin; T[1][1] = cos;
  T[2][2] = 1;
  T[3][3] = cos;  T[3][4] = sin;
  T[4][3] = -sin; T[4][4] = cos;
  T[5][5] = 1;
  return T;
}

// ---- Fixed-end forces ----
// Returns the reactions of a fully clamped element under its span loads
// (forces exerted by the nodes on the element ends, local coords).
// They oppose the applied load, hence the minus signs for forces.
function computeFixedEndForces(
  element: FrameElement, loads: Load[], nodeMap: Map<string, FrameNode>,
  L: number, cos: number, sin: number,
): number[] {
  const fef = zerosVec(6);

  for (const load of loads) {
    if (load.elementId !== element.id) continue;

    if (load.type === 'concentrated_force') {
      const a = load.position * L;
      const b = L - a;
      const fxLocal = load.fx * cos + load.fy * sin;
      const fyLocal = -load.fx * sin + load.fy * cos;

      fef[0] -= fxLocal * b / L;
      fef[3] -= fxLocal * a / L;
      fef[1] -= fyLocal * b * b * (3 * a + b) / (L * L * L);
      fef[2] -= fyLocal * a * b * b / (L * L);
      fef[4] -= fyLocal * a * a * (a + 3 * b) / (L * L * L);
      fef[5] += fyLocal * a * a * b / (L * L);

    } else if (load.type === 'concentrated_moment') {
      const a = load.position * L;
      const b = L - a;
      const M = load.m;

      fef[1] += 6 * M * a * b / (L * L * L);
      fef[2] += M * b * (2 * a - b) / (L * L);
      fef[4] -= 6 * M * a * b / (L * L * L);
      fef[5] += M * a * (2 * b - a) / (L * L);

    } else if (load.type === 'distributed') {
      const q1y = load.qyStart;
      const q2y = load.qyEnd;
      const q1x = load.qxStart;
      const q2x = load.qxEnd;

      const qu = q1y;
      const qt = q2y - q1y;

      fef[1] -= qu * L / 2;
      fef[2] -= qu * L * L / 12;
      fef[4] -= qu * L / 2;
      fef[5] += qu * L * L / 12;

      fef[1] -= 3 * qt * L / 20;
      fef[2] -= qt * L * L / 30;
      fef[4] -= 7 * qt * L / 20;
      fef[5] += qt * L * L / 20;

      const qua = q1x;
      const qta = q2x - q1x;
      fef[0] -= qua * L / 2 + qta * L / 6;
      fef[3] -= qua * L / 2 + qta * L / 3;
    }
  }

  return fef;
}

// ---- Support DOF constraints ----
function getConstrainedDofs(support: SupportType): boolean[] {
  switch (support) {
    case 'fixed': return [true, true, true];
    case 'pinned': return [true, true, false];
    case 'roller_x': return [false, true, false];
    case 'roller_y': return [true, false, false];
    case 'free': return [false, false, false];
    default: return [false, false, false];
  }
}

// ---- Internal forces along element ----
// N > 0 — tension, M > 0 — tension on the local −y side (sagging).
function computeElementInternalForces(
  element: FrameElement, loads: Load[],
  localEndForces: number[], L: number, cos: number, sin: number,
  numPoints: number = 20,
): ElementResults {
  const stations: number[] = [];
  const M: number[] = [];
  const Q: number[] = [];
  const N: number[] = [];

  const dx = L / numPoints;

  for (let i = 0; i <= numPoints; i++) {
    const x = i * dx;
    stations.push(x);

    let n = -localEndForces[0];
    let q = localEndForces[1];
    let m = -localEndForces[2] + localEndForces[1] * x;

    for (const load of loads) {
      if (load.elementId !== element.id) continue;

      if (load.type === 'concentrated_force') {
        const a = load.position * L;
        if (x >= a) {
          const fxLocal = load.fx * cos + load.fy * sin;
          const fyLocal = -load.fx * sin + load.fy * cos;
          n -= fxLocal;
          q += fyLocal;
          m += fyLocal * (x - a);
        }
      } else if (load.type === 'concentrated_moment') {
        const a = load.position * L;
        if (x >= a) {
          m -= load.m;
        }
      } else if (load.type === 'distributed') {
        const q1y = load.qyStart;
        const q2y = load.qyEnd;
        const q1x = load.qxStart;
        const q2x = load.qxEnd;

        const totalQy = q1y * x + (q2y - q1y) * x * x / (2 * L);
        q += totalQy;

        const momentFromDist = q1y * x * x / 2 + (q2y - q1y) * x * x * x / (6 * L);
        m += momentFromDist;

        const totalQx = q1x * x + (q2x - q1x) * x * x / (2 * L);
        n -= totalQx;
      }
    }

    N.push(n);
    Q.push(q);
    M.push(m);
  }

  return {
    elementId: element.id,
    stations, M, Q, N,
    localForces: localEndForces,
  };
}

// ---- Main solver ----
export function solve(model: FrameModel): SolverResult {
  const log = new SolverLogger();
  const { nodes, elements, loads } = model;

  const emptyResult = (error: string, dsi = 0): SolverResult => ({
    success: false, error, elementResults: [], displacements: [],
    reactions: [], degreeOfIndeterminacy: dsi, log: log.entries,
  });

  // ─── Шаг 0: Проверка модели ───
  log.heading('Шаг 0. Проверка исходных данных');

  if (nodes.length === 0 || elements.length === 0) {
    log.info('❌ Модель пуста');
    return emptyResult('Модель пуста: добавьте узлы и элементы');
  }

  log.step(`Узлов: ${nodes.length}, стержней: ${elements.length}, нагрузок: ${loads.length}`);

  const nodeMap = new Map<string, FrameNode>();
  const nodeIndexMap = new Map<string, number>();
  nodes.forEach((n, i) => {
    nodeMap.set(n.id, n);
    nodeIndexMap.set(n.id, i);
  });

  // Log nodes
  const nodesInfo = nodes.map(n =>
    `  ${n.label || n.id}: (${n.x}, ${n.y}) — ${supportName(n.support)}`
  ).join('\n');
  log.substep('Узлы:', nodesInfo);

  // Log elements
  const elemsInfo = elements.map(e => {
    const n1 = nodeMap.get(e.startNodeId)!;
    const n2 = nodeMap.get(e.endNodeId)!;
    const dx = n2.x - n1.x;
    const dy = n2.y - n1.y;
    const L = Math.sqrt(dx * dx + dy * dy);
    return `  ${e.label || e.id}: ${n1.label || e.startNodeId}→${n2.label || e.endNodeId}, L=${fmtNum(L, 3)} м, E=${(e.E / 1e9).toFixed(1)} ГПа, A=${(e.A * 1e4).toFixed(2)} см², I=${(e.I * 1e8).toFixed(2)} см⁴`;
  }).join('\n');
  log.substep('Стержни:', elemsInfo);

  // Log loads
  if (loads.length > 0) {
    const loadsInfo = loads.map(l => {
      const elem = elements.find(e => e.id === l.elementId);
      const eName = elem?.label || l.elementId;
      if (l.type === 'concentrated_force')
        return `  Стержень ${eName}: Сила @ ${(l.position * 100).toFixed(0)}%, Fx=${(l.fx / 1000).toFixed(2)} kN, Fy=${(l.fy / 1000).toFixed(2)} kN`;
      if (l.type === 'concentrated_moment')
        return `  Стержень ${eName}: Момент @ ${(l.position * 100).toFixed(0)}%, M=${(l.m / 1000).toFixed(2)} kN·m`;
      if (l.type === 'distributed')
        return `  Стержень ${eName}: Распред. qy=${(l.qyStart / 1000).toFixed(2)}..${(l.qyEnd / 1000).toFixed(2)} kN/м`;
      return '';
    }).join('\n');
    log.substep('Нагрузки:', loadsInfo);
  }

  const ndof = nodes.length * 3;
  log.info(`Общее число степеней свободы: ${ndof} (${nodes.length} × 3)`);

  // ─── Шаг 1: Локальные матрицы жёсткости ───
  log.heading('Шаг 1. Локальные матрицы жёсткости элементов');

  const K = zeros(ndof, ndof);
  const F = zerosVec(ndof);

  const elemData: {
    elem: FrameElement; L: number; cos: number; sin: number;
    T: Matrix; kLocal: Matrix; fefLocal: number[]; dofIndices: number[];
  }[] = [];

  const localDofLabels = ['N₁', 'Q₁', 'M₁', 'N₂', 'Q₂', 'M₂'];

  for (const elem of elements) {
    const ni = nodeMap.get(elem.startNodeId)!;
    const nj = nodeMap.get(elem.endNodeId)!;

    const dx = nj.x - ni.x;
    const dy = nj.y - ni.y;
    const L = Math.sqrt(dx * dx + dy * dy);

    if (L < 1e-10) {
      log.info(`❌ Элемент ${elem.label || elem.id}: нулевая длина`);
      return emptyResult(`Элемент ${elem.id}: нулевая длина`);
    }

    const cos = dx / L;
    const sin = dy / L;
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;

    const eName = elem.label || elem.id;
    log.step(`Стержень ${eName}: L=${fmtNum(L, 3)} м, α=${fmtNum(angle, 1)}°`);

    const kLocal = localStiffness(elem.E, elem.A, elem.I, L);
    log.matrix(
      `k_local [${eName}] (6×6):`,
      fmtMatrix6x6(kLocal, localDofLabels)
    );

    const T = transformationMatrix(cos, sin);
    log.substep(`Матрица трансформации T [${eName}]: cos=${fmtNum(cos, 4)}, sin=${fmtNum(sin, 4)}`);

    const Tt = transpose(T);
    const kGlobal = matMul(matMul(Tt, kLocal), T);
    log.substep(`k_global [${eName}] = Tᵀ · k_local · T — вычислено`);

    // Fixed-end forces
    const fefLocal = computeFixedEndForces(elem, loads, nodeMap, L, cos, sin);
    const hasLoads = fefLocal.some(v => Math.abs(v) > 1e-6);
    if (hasLoads) {
      log.substep(
        `Реакции защемления (FEF) [${eName}]:`,
        fmtVec(fefLocal, localDofLabels)
      );
    }

    const fefGlobal = matVecMul(Tt, fefLocal);

    const iIdx = nodeIndexMap.get(elem.startNodeId)!;
    const jIdx = nodeIndexMap.get(elem.endNodeId)!;
    const dofIndices = [
      3 * iIdx, 3 * iIdx + 1, 3 * iIdx + 2,
      3 * jIdx, 3 * jIdx + 1, 3 * jIdx + 2,
    ];

    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        K[dofIndices[r]][dofIndices[c]] += kGlobal[r][c];
      }
      F[dofIndices[r]] -= fefGlobal[r];
    }

    elemData.push({ elem, L, cos, sin, T, kLocal, fefLocal, dofIndices });
  }

  // ─── Шаг 2: Глобальная матрица жёсткости ───
  log.heading('Шаг 2. Сборка глобальной матрицы жёсткости');
  log.step(`Размер K: ${ndof}×${ndof}`);

  // Build DOF labels for display
  const allDofLabels = nodes.flatMap(n => {
    const label = n.label || n.id;
    return [`${label}.dx`, `${label}.dy`, `${label}.φ`];
  });

  if (ndof <= 15) {
    log.matrix('Глобальная матрица K:', fmtMatrix6x6(K, allDofLabels));
  } else {
    log.info(`Матрица K слишком велика для вывода (${ndof}×${ndof}), показаны диагональные элементы:`,
      allDofLabels.map((l, i) => `  K[${l}][${l}] = ${fmtNum(K[i][i])}`).join('\n')
    );
  }

  log.step('Вектор эквивалентных узловых нагрузок F:',
    fmtVec(F, allDofLabels)
  );

  // ─── Шаг 3: Граничные условия ───
  log.heading('Шаг 3. Граничные условия (опоры)');

  const constrainedDofs = new Set<number>();
  let numConstraints = 0;
  const constraintDescriptions: string[] = [];

  for (const node of nodes) {
    const idx = nodeIndexMap.get(node.id)!;
    const constrained = getConstrainedDofs(node.support);
    const nLabel = node.label || node.id;

    if (constrained[0]) { constrainedDofs.add(3 * idx); numConstraints++; constraintDescriptions.push(`${nLabel}.dx = 0`); }
    if (constrained[1]) { constrainedDofs.add(3 * idx + 1); numConstraints++; constraintDescriptions.push(`${nLabel}.dy = 0`); }
    if (constrained[2]) { constrainedDofs.add(3 * idx + 2); numConstraints++; constraintDescriptions.push(`${nLabel}.φ = 0`); }
  }

  log.step(`Число связей: ${numConstraints}`);
  if (constraintDescriptions.length > 0) {
    log.substep('Закреплённые DOF:', constraintDescriptions.map(d => `  ${d}`).join('\n'));
  }

  const dsi = 3 * elements.length + numConstraints - 3 * nodes.length;

  log.step(`Степень статической неопределимости: СН = 3×${elements.length} + ${numConstraints} − 3×${nodes.length} = ${dsi}`);

  if (numConstraints < 3) {
    log.info('❌ Недостаточно опорных связей');
    return emptyResult('Недостаточно опорных связей (нужно минимум 3)', dsi);
  }

  // ─── Шаг 4: Разделение DOF ───
  log.heading('Шаг 4. Разделение степеней свободы');

  const freeDofs: number[] = [];
  const fixedDofs: number[] = [];
  for (let i = 0; i < ndof; i++) {
    if (constrainedDofs.has(i)) fixedDofs.push(i);
    else freeDofs.push(i);
  }

  log.step(`Свободных DOF: ${freeDofs.length}, закреплённых: ${fixedDofs.length}`);
  log.substep(
    'Свободные:',
    freeDofs.map(d => `  [${d}] ${allDofLabels[d]}`).join('\n')
  );
  log.substep(
    'Закреплённые:',
    fixedDofs.map(d => `  [${d}] ${allDofLabels[d]}`).join('\n')
  );

  if (freeDofs.length === 0) {
    log.info('Все DOF закреплены — вычисляем только реакции');
    const displacements: NodeDisplacement[] = nodes.map(n => ({
      nodeId: n.id, dx: 0, dy: 0, phi: 0,
    }));
    const reactions = computeReactions(nodes, nodeIndexMap, zerosVec(ndof), K, F);
    const elementResults = elemData.map(ed =>
      computeElementInternalForces(ed.elem, loads, ed.fefLocal, ed.L, ed.cos, ed.sin)
    );
    return {
      success: true, elementResults, displacements, reactions,
      degreeOfIndeterminacy: dsi, log: log.entries,
    };
  }

  // ─── Шаг 5: Решение СЛАУ ───
  log.heading('Шаг 5. Решение системы K_ff · U_f = F_f');

  const nf = freeDofs.length;
  const Kff = zeros(nf, nf);
  const Ff = zerosVec(nf);

  for (let i = 0; i < nf; i++) {
    Ff[i] = F[freeDofs[i]];
    for (let j = 0; j < nf; j++) {
      Kff[i][j] = K[freeDofs[i]][freeDofs[j]];
    }
  }

  log.step(`Размер подсистемы: ${nf}×${nf}`);

  const freeDofLabels = freeDofs.map(d => allDofLabels[d]);

  if (nf <= 12) {
    log.matrix('K_ff:', fmtMatrix6x6(Kff, freeDofLabels));
  }

  log.substep('F_f:', fmtVec(Ff, freeDofLabels));

  log.step('Метод решения: Гаусс с частичным выбором ведущего элемента');

  const Uf = solveLinear(Kff, Ff);
  if (!Uf) {
    log.info('❌ Матрица K_ff вырождена');
    return emptyResult('Система линейных уравнений вырождена — проверьте геометрическую неизменяемость', dsi);
  }

  log.result('Решение U_f:', fmtVec(Uf, freeDofLabels));

  // Full displacement vector
  const U = zerosVec(ndof);
  for (let i = 0; i < nf; i++) {
    U[freeDofs[i]] = Uf[i];
  }

  // ─── Шаг 6: Перемещения узлов ───
  log.heading('Шаг 6. Перемещения узлов');

  const displacements: NodeDisplacement[] = nodes.map(node => {
    const idx = nodeIndexMap.get(node.id)!;
    return {
      nodeId: node.id,
      dx: U[3 * idx],
      dy: U[3 * idx + 1],
      phi: U[3 * idx + 2],
    };
  });

  const dispDetails = displacements.map(d => {
    const node = nodeMap.get(d.nodeId)!;
    return `  ${node.label || d.nodeId}: δx=${fmtNum(d.dx * 1000, 4)} мм, δy=${fmtNum(d.dy * 1000, 4)} мм, φ=${fmtNum(d.phi * 1000, 4)} мрад`;
  }).join('\n');
  log.result('Узловые перемещения:', dispDetails);

  // ─── Шаг 7: Реакции опор ───
  log.heading('Шаг 7. Реакции опор (R = K·U − F)');

  const reactions = computeReactions(nodes, nodeIndexMap, U, K, F);

  const reactDetails = reactions.map(r => {
    const node = nodeMap.get(r.nodeId)!;
    const parts: string[] = [];
    if (Math.abs(r.Rx) > 0.01) parts.push(`Rx=${fmtNum(r.Rx / 1000, 3)} kN`);
    if (Math.abs(r.Ry) > 0.01) parts.push(`Ry=${fmtNum(r.Ry / 1000, 3)} kN`);
    if (Math.abs(r.Rm) > 0.01) parts.push(`M=${fmtNum(r.Rm / 1000, 3)} kN·m`);
    return `  ${node.label || r.nodeId}: ${parts.join(', ')}`;
  }).join('\n');
  log.result('Реакции:', reactDetails);

  // Equilibrium check: reactions + applied loads = 0
  let sumFx = 0, sumFy = 0;
  for (const r of reactions) { sumFx += r.Rx; sumFy += r.Ry; }
  for (const l of loads) {
    if (l.type === 'concentrated_force') { sumFx += l.fx; sumFy += l.fy; }
    else if (l.type === 'distributed') {
      const elem = elements.find(e => e.id === l.elementId);
      if (elem) {
        const n1 = nodeMap.get(elem.startNodeId)!;
        const n2 = nodeMap.get(elem.endNodeId)!;
        const dx = n2.x - n1.x; const dy = n2.y - n1.y;
        const eL = Math.sqrt(dx * dx + dy * dy);
        const eCos = dx / eL; const eSin = dy / eL;
        const avgQx = (l.qxStart + l.qxEnd) / 2;
        const avgQy = (l.qyStart + l.qyEnd) / 2;
        sumFx += (avgQx * eCos - avgQy * eSin) * eL;
        sumFy += (avgQx * eSin + avgQy * eCos) * eL;
      }
    }
  }
  log.info(
    `Проверка равновесия: ΣFx = ${fmtNum(sumFx / 1000, 6)} kN, ΣFy = ${fmtNum(sumFy / 1000, 6)} kN`,
    Math.abs(sumFx) < 1 && Math.abs(sumFy) < 1
      ? '✅ Равновесие соблюдено (невязка < 0.001 kN)'
      : '⚠️ Невязка превышает допуск'
  );

  // ─── Шаг 8: Внутренние усилия ───
  log.heading('Шаг 8. Внутренние усилия элементов');

  const elementResults: ElementResults[] = elemData.map(ed => {
    const eName = ed.elem.label || ed.elem.id;
    const uGlobal = ed.dofIndices.map(i => U[i]);
    const uLocal = matVecMul(ed.T, uGlobal);
    const klu = matVecMul(ed.kLocal, uLocal);
    const localEndForces = klu.map((v, i) => v + ed.fefLocal[i]);

    log.step(`Стержень ${eName}:`);
    log.substep(
      'Перемещения узлов (локальные):',
      fmtVec(uLocal, localDofLabels)
    );
    log.substep(
      'Концевые усилия (k·u + FEF):',
      fmtVec(localEndForces, localDofLabels)
    );

    const result = computeElementInternalForces(
      ed.elem, loads, localEndForces, ed.L, ed.cos, ed.sin
    );

    const maxM = Math.max(...result.M.map(Math.abs));
    const maxQ = Math.max(...result.Q.map(Math.abs));
    const maxN = Math.max(...result.N.map(Math.abs));
    log.result(
      `Max: |M|=${fmtNum(maxM / 1000, 3)} kN·м, |Q|=${fmtNum(maxQ / 1000, 3)} kN, |N|=${fmtNum(maxN / 1000, 3)} kN`
    );

    return result;
  });

  log.heading('Расчёт завершён');

  return {
    success: true,
    elementResults,
    displacements,
    reactions,
    degreeOfIndeterminacy: dsi,
    log: log.entries,
  };
}

function computeReactions(
  nodes: FrameNode[], nodeIndexMap: Map<string, number>,
  U: number[], K: Matrix, F: number[],
): Reaction[] {
  const KU = matVecMul(K, U);
  const reactions: Reaction[] = [];
  for (const node of nodes) {
    if (node.support === 'free') continue;
    const idx = nodeIndexMap.get(node.id)!;
    const constrained = getConstrainedDofs(node.support);
    const Rx = constrained[0] ? KU[3 * idx] - F[3 * idx] : 0;
    const Ry = constrained[1] ? KU[3 * idx + 1] - F[3 * idx + 1] : 0;
    const Rm = constrained[2] ? KU[3 * idx + 2] - F[3 * idx + 2] : 0;
    reactions.push({ nodeId: node.id, Rx, Ry, Rm });
  }
  return reactions;
}
