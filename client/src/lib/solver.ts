/**
 * Direct Stiffness Method solver for 2D frames
 * Handles statically indeterminate structures naturally
 * Each node has 3 DOFs: dx, dy, rotation
 */

import type {
  FrameModel, FrameNode, FrameElement, Load,
  SolverResult, ElementResults, NodeDisplacement, Reaction,
  SupportType,
} from './types';

// ---- Matrix utilities (no external deps) ----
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
  // Augmented matrix
  const aug: number[][] = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    // Partial pivoting
    let maxRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(aug[row][col]) > maxVal) {
        maxVal = Math.abs(aug[row][col]);
        maxRow = row;
      }
    }
    if (maxVal < 1e-14) return null; // singular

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

  // Axial
  k[0][0] = ea; k[0][3] = -ea;
  k[3][0] = -ea; k[3][3] = ea;

  // Bending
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

// ---- Fixed-end forces for loads in local coordinates ----
function computeFixedEndForces(
  element: FrameElement,
  loads: Load[],
  nodeMap: Map<string, FrameNode>,
  L: number,
  cos: number,
  sin: number,
): number[] {
  const fef = zerosVec(6); // local: [N1, Q1, M1, N2, Q2, M2]

  for (const load of loads) {
    if (load.elementId !== element.id) continue;

    if (load.type === 'concentrated_force') {
      const a = load.position * L;
      const b = L - a;
      // Transform global forces to local
      const fxLocal = load.fx * cos + load.fy * sin;   // axial
      const fyLocal = -load.fx * sin + load.fy * cos;  // transverse

      // Axial FEF
      fef[0] += fxLocal * b / L;
      fef[3] += fxLocal * a / L;

      // Transverse FEF (beam with fixed ends)
      fef[1] += fyLocal * b * b * (3 * a + b) / (L * L * L);
      fef[2] += fyLocal * a * b * b / (L * L);
      fef[4] += fyLocal * a * a * (a + 3 * b) / (L * L * L);
      fef[5] += -fyLocal * a * a * b / (L * L);

    } else if (load.type === 'concentrated_moment') {
      const a = load.position * L;
      const b = L - a;
      const M = load.m;

      fef[1] += -6 * M * a * b / (L * L * L);
      fef[2] += M * b * (2 * a - b) / (L * L);
      fef[4] += 6 * M * a * b / (L * L * L);
      fef[5] += M * a * (2 * b - a) / (L * L);

    } else if (load.type === 'distributed') {
      // Linear distributed load in local coordinates
      const q1y = load.qyStart;
      const q2y = load.qyEnd;
      const q1x = load.qxStart;
      const q2x = load.qxEnd;

      // Uniform part + triangular part for transverse
      // q(x) = q1 + (q2-q1)*x/L
      // Uniform part = q1
      // Triangular part = (q2-q1)*x/L
      const qu = q1y;
      const qt = q2y - q1y;

      // Uniform transverse FEF
      fef[1] += qu * L / 2;
      fef[2] += qu * L * L / 12;
      fef[4] += qu * L / 2;
      fef[5] += -qu * L * L / 12;

      // Triangular transverse FEF (load increases from 0 to qt at end)
      fef[1] += 3 * qt * L / 20;
      fef[2] += qt * L * L / 30;
      fef[4] += 7 * qt * L / 20;
      fef[5] += -qt * L * L / 20;

      // Axial distributed (uniform + triangular)
      const qua = q1x;
      const qta = q2x - q1x;
      fef[0] += qua * L / 2 + qta * L / 3;
      fef[3] += qua * L / 2 + qta * L / 6;
    }
  }

  return fef;
}

// ---- Support DOF constraints ----
function getConstrainedDofs(support: SupportType): boolean[] {
  // [dx, dy, rotation]
  switch (support) {
    case 'fixed': return [true, true, true];
    case 'pinned': return [true, true, false];
    case 'roller_x': return [false, true, false]; // free in X, fixed in Y
    case 'roller_y': return [true, false, false]; // fixed in X, free in Y
    case 'free': return [false, false, false];
    default: return [false, false, false];
  }
}

// ---- Internal forces along element ----
function computeElementInternalForces(
  element: FrameElement,
  loads: Load[],
  localEndForces: number[], // actual end forces [N1, Q1, M1, N2, Q2, M2]
  L: number,
  cos: number,
  sin: number,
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

    // Start from left end forces
    let n = -localEndForces[0]; // axial from left (tension positive)
    let q = localEndForces[1];  // shear from left
    let m = -localEndForces[2]; // moment from left

    // Add effect of shear on moment, axial stays from end force
    q = localEndForces[1];
    m = -localEndForces[2] + localEndForces[1] * x;
    n = -localEndForces[0];

    // Add load contributions
    for (const load of loads) {
      if (load.elementId !== element.id) continue;

      if (load.type === 'concentrated_force') {
        const a = load.position * L;
        if (x >= a) {
          const fxLocal = load.fx * cos + load.fy * sin;
          const fyLocal = -load.fx * sin + load.fy * cos;
          n += fxLocal;
          q -= fyLocal;
          m -= fyLocal * (x - a);
        }
      } else if (load.type === 'concentrated_moment') {
        const a = load.position * L;
        if (x >= a) {
          m += load.m;
        }
      } else if (load.type === 'distributed') {
        const q1y = load.qyStart;
        const q2y = load.qyEnd;
        const q1x = load.qxStart;
        const q2x = load.qxEnd;

        // Transverse: q(s) = q1y + (q2y - q1y) * s / L for s in [0, x]
        const qy_at_x = q1y + (q2y - q1y) * x / L;
        // Integral of q from 0 to x
        const totalQy = q1y * x + (q2y - q1y) * x * x / (2 * L);
        q -= totalQy;

        // Moment from distributed load
        const momentFromDist = q1y * x * x / 2 + (q2y - q1y) * x * x * x / (6 * L);
        m -= momentFromDist;

        // Axial distributed
        const totalQx = q1x * x + (q2x - q1x) * x * x / (2 * L);
        n += totalQx;
      }
    }

    // Convention: positive M causes tension on bottom
    N.push(n);
    Q.push(q);
    M.push(m);
  }

  return {
    elementId: element.id,
    stations,
    M, Q, N,
    localForces: localEndForces,
  };
}

// ---- Main solver ----
export function solve(model: FrameModel): SolverResult {
  const { nodes, elements, loads } = model;

  if (nodes.length === 0 || elements.length === 0) {
    return {
      success: false,
      error: 'Модель пуста: добавьте узлы и элементы',
      elementResults: [],
      displacements: [],
      reactions: [],
      degreeOfIndeterminacy: 0,
    };
  }

  const nodeMap = new Map<string, FrameNode>();
  const nodeIndexMap = new Map<string, number>();
  nodes.forEach((n, i) => {
    nodeMap.set(n.id, n);
    nodeIndexMap.set(n.id, i);
  });

  const ndof = nodes.length * 3;

  // Global stiffness matrix and force vector
  const K = zeros(ndof, ndof);
  const F = zerosVec(ndof);

  // Element data storage
  const elemData: {
    elem: FrameElement;
    L: number;
    cos: number;
    sin: number;
    T: Matrix;
    kLocal: Matrix;
    fefLocal: number[];
    dofIndices: number[];
  }[] = [];

  for (const elem of elements) {
    const ni = nodeMap.get(elem.startNodeId)!;
    const nj = nodeMap.get(elem.endNodeId)!;

    const dx = nj.x - ni.x;
    const dy = nj.y - ni.y;
    const L = Math.sqrt(dx * dx + dy * dy);

    if (L < 1e-10) {
      return {
        success: false,
        error: `Элемент ${elem.id}: нулевая длина`,
        elementResults: [],
        displacements: [],
        reactions: [],
        degreeOfIndeterminacy: 0,
      };
    }

    const cos = dx / L;
    const sin = dy / L;

    const kLocal = localStiffness(elem.E, elem.A, elem.I, L);
    const T = transformationMatrix(cos, sin);
    const Tt = transpose(T);
    const kGlobal = matMul(matMul(Tt, kLocal), T);

    // Fixed-end forces in local
    const fefLocal = computeFixedEndForces(elem, loads, nodeMap, L, cos, sin);

    // Transform FEF to global
    const fefGlobal = matVecMul(Tt, fefLocal);

    // DOF indices: node_i -> [3*i, 3*i+1, 3*i+2], node_j -> [3*j, 3*j+1, 3*j+2]
    const iIdx = nodeIndexMap.get(elem.startNodeId)!;
    const jIdx = nodeIndexMap.get(elem.endNodeId)!;
    const dofIndices = [
      3 * iIdx, 3 * iIdx + 1, 3 * iIdx + 2,
      3 * jIdx, 3 * jIdx + 1, 3 * jIdx + 2,
    ];

    // Assemble global K
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        K[dofIndices[r]][dofIndices[c]] += kGlobal[r][c];
      }
      // Equivalent nodal loads (negative of FEF)
      F[dofIndices[r]] -= fefGlobal[r];
    }

    elemData.push({ elem, L, cos, sin, T, kLocal, fefLocal, dofIndices });
  }

  // Determine constrained DOFs
  const constrainedDofs = new Set<number>();
  let numConstraints = 0;
  for (const node of nodes) {
    const idx = nodeIndexMap.get(node.id)!;
    const constrained = getConstrainedDofs(node.support);
    if (constrained[0]) { constrainedDofs.add(3 * idx); numConstraints++; }
    if (constrained[1]) { constrainedDofs.add(3 * idx + 1); numConstraints++; }
    if (constrained[2]) { constrainedDofs.add(3 * idx + 2); numConstraints++; }
  }

  // Degree of static indeterminacy
  // For frames: DSI = 3*numElements + numConstraints - 3*numNodes
  const dsi = 3 * elements.length + numConstraints - 3 * nodes.length;

  // Check if structure has enough constraints
  if (numConstraints < 3) {
    return {
      success: false,
      error: 'Недостаточно опорных связей (нужно минимум 3)',
      elementResults: [],
      displacements: [],
      reactions: [],
      degreeOfIndeterminacy: dsi,
    };
  }

  // Partition: free DOFs vs constrained DOFs
  const freeDofs: number[] = [];
  const fixedDofs: number[] = [];
  for (let i = 0; i < ndof; i++) {
    if (constrainedDofs.has(i)) fixedDofs.push(i);
    else freeDofs.push(i);
  }

  if (freeDofs.length === 0) {
    // Fully constrained - just compute reactions
    const displacements: NodeDisplacement[] = nodes.map(n => ({
      nodeId: n.id, dx: 0, dy: 0, phi: 0,
    }));

    const reactions = computeReactions(nodes, nodeIndexMap, zerosVec(ndof), K, F);

    const elementResults = elemData.map(ed => {
      const uLocal = zerosVec(6);
      return computeElementInternalForces(
        ed.elem, loads, ed.fefLocal, ed.L, ed.cos, ed.sin
      );
    });

    return {
      success: true,
      elementResults,
      displacements,
      reactions,
      degreeOfIndeterminacy: dsi,
    };
  }

  // Extract submatrices for free DOFs
  const nf = freeDofs.length;
  const Kff = zeros(nf, nf);
  const Ff = zerosVec(nf);

  for (let i = 0; i < nf; i++) {
    Ff[i] = F[freeDofs[i]];
    for (let j = 0; j < nf; j++) {
      Kff[i][j] = K[freeDofs[i]][freeDofs[j]];
    }
  }

  // Solve Kff * Uf = Ff
  const Uf = solveLinear(Kff, Ff);
  if (!Uf) {
    return {
      success: false,
      error: 'Система линейных уравнений вырождена — проверьте геометрическую неизменяемость',
      elementResults: [],
      displacements: [],
      reactions: [],
      degreeOfIndeterminacy: dsi,
    };
  }

  // Full displacement vector
  const U = zerosVec(ndof);
  for (let i = 0; i < nf; i++) {
    U[freeDofs[i]] = Uf[i];
  }

  // Node displacements
  const displacements: NodeDisplacement[] = nodes.map(node => {
    const idx = nodeIndexMap.get(node.id)!;
    return {
      nodeId: node.id,
      dx: U[3 * idx],
      dy: U[3 * idx + 1],
      phi: U[3 * idx + 2],
    };
  });

  // Reactions
  const reactions = computeReactions(nodes, nodeIndexMap, U, K, F);

  // Element internal forces
  const elementResults: ElementResults[] = elemData.map(ed => {
    // Extract element displacements in global
    const uGlobal = ed.dofIndices.map(i => U[i]);
    // Transform to local
    const uLocal = matVecMul(ed.T, uGlobal);
    // Local end forces = kLocal * uLocal + fefLocal
    const klu = matVecMul(ed.kLocal, uLocal);
    const localEndForces = klu.map((v, i) => v + ed.fefLocal[i]);

    return computeElementInternalForces(
      ed.elem, loads, localEndForces, ed.L, ed.cos, ed.sin
    );
  });

  return {
    success: true,
    elementResults,
    displacements,
    reactions,
    degreeOfIndeterminacy: dsi,
  };
}

function computeReactions(
  nodes: FrameNode[],
  nodeIndexMap: Map<string, number>,
  U: number[],
  K: Matrix,
  F: number[],
): Reaction[] {
  const ndof = U.length;
  // R = K*U - F (for constrained DOFs, F includes equivalent nodal loads)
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
