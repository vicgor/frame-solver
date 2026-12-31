/**
 * CI tests for the DSM solver.
 *
 * Part 1 — global equilibrium on the 3 built-in examples:
 *   ΣFx = 0, ΣFy = 0, ΣM = 0 (support reactions + applied loads).
 * Part 2 — reference cases with closed-form answers
 *   (reactions, bending moments, deflection sign and value).
 *
 * Sign convention: fx/fy along global +X/+Y (Y up), qx/qy along local axes,
 * moments counter-clockwise positive; M > 0 is sagging (tension on local −y side).
 *
 * Usage: npx tsx tests/equilibrium.test.ts
 * Exit code 0 = all pass, 1 = failure
 */

import { solve } from '../client/src/lib/solver';
import type { FrameModel, SolverResult } from '../client/src/lib/types';

const E = 2.1e11;
const A = 0.01;
const I = 8.33e-6;
const EI = E * I;

// ─── Built-in examples (same as store.ts) ───

const examples: Record<string, FrameModel> = {
  'portal (П-рама)': {
    nodes: [
      { id: 'n1', x: 0, y: 0, support: 'fixed', label: 'A' },
      { id: 'n2', x: 0, y: 4, support: 'free', label: 'B' },
      { id: 'n3', x: 6, y: 4, support: 'free', label: 'C' },
      { id: 'n4', x: 6, y: 0, support: 'fixed', label: 'D' },
    ],
    elements: [
      { id: 'e1', startNodeId: 'n1', endNodeId: 'n2', E, A, I, label: '1' },
      { id: 'e2', startNodeId: 'n2', endNodeId: 'n3', E, A, I, label: '2' },
      { id: 'e3', startNodeId: 'n3', endNodeId: 'n4', E, A, I, label: '3' },
    ],
    loads: [
      {
        id: 'l1', type: 'distributed', elementId: 'e2',
        qxStart: 0, qxEnd: 0, qyStart: -20000, qyEnd: -20000,
      },
    ],
  },

  'lframe (Г-рама)': {
    nodes: [
      { id: 'n1', x: 0, y: 0, support: 'fixed', label: 'A' },
      { id: 'n2', x: 0, y: 3, support: 'free', label: 'B' },
      { id: 'n3', x: 4, y: 3, support: 'pinned', label: 'C' },
    ],
    elements: [
      { id: 'e1', startNodeId: 'n1', endNodeId: 'n2', E, A, I, label: '1' },
      { id: 'e2', startNodeId: 'n2', endNodeId: 'n3', E, A, I, label: '2' },
    ],
    loads: [
      {
        id: 'l1', type: 'concentrated_force', elementId: 'e2',
        position: 0.5, fx: 0, fy: -30000,
      },
    ],
  },

  'continuous_beam (Балка)': {
    nodes: [
      { id: 'n1', x: 0, y: 0, support: 'pinned', label: 'A' },
      { id: 'n2', x: 4, y: 0, support: 'roller_x', label: 'B' },
      { id: 'n3', x: 8, y: 0, support: 'roller_x', label: 'C' },
    ],
    elements: [
      { id: 'e1', startNodeId: 'n1', endNodeId: 'n2', E, A, I, label: '1' },
      { id: 'e2', startNodeId: 'n2', endNodeId: 'n3', E, A, I, label: '2' },
    ],
    loads: [
      {
        id: 'l1', type: 'distributed', elementId: 'e1',
        qxStart: 0, qxEnd: 0, qyStart: -15000, qyEnd: -15000,
      },
      {
        id: 'l2', type: 'concentrated_force', elementId: 'e2',
        position: 0.5, fx: 0, fy: -40000,
      },
    ],
  },
};

// ─── Helpers ───

let failures = 0;

function pass(msg: string) {
  console.log(`  ✓ ${msg}`);
}

function fail(msg: string) {
  console.log(`  ✗ FAIL: ${msg}`);
  failures++;
}

function near(label: string, actual: number, expected: number, tol: number) {
  if (Math.abs(actual - expected) <= tol) {
    pass(`${label} = ${actual.toFixed(3)} (ожидалось ${expected.toFixed(3)} ± ${tol})`);
  } else {
    fail(`${label} = ${actual.toFixed(3)}, ожидалось ${expected.toFixed(3)} ± ${tol}`);
  }
}

function reactionAt(result: SolverResult, nodeId: string) {
  return result.reactions.find(r => r.nodeId === nodeId)!;
}

function dispAt(result: SolverResult, nodeId: string) {
  return result.displacements.find(d => d.nodeId === nodeId)!;
}

function forcesOf(result: SolverResult, elementId: string) {
  return result.elementResults.find(er => er.elementId === elementId)!;
}

// Resultant of all applied loads: force (N) and moment about the origin (N·m)
function appliedResultant(model: FrameModel) {
  let fx = 0;
  let fy = 0;
  let mz = 0;

  for (const load of model.loads) {
    const elem = model.elements.find(e => e.id === load.elementId);
    if (!elem) continue;
    const n1 = model.nodes.find(n => n.id === elem.startNodeId)!;
    const n2 = model.nodes.find(n => n.id === elem.endNodeId)!;
    const dx = n2.x - n1.x;
    const dy = n2.y - n1.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const cos = dx / len;
    const sin = dy / len;

    if (load.type === 'concentrated_force') {
      const px = n1.x + dx * load.position;
      const py = n1.y + dy * load.position;
      fx += load.fx;
      fy += load.fy;
      mz += px * load.fy - py * load.fx;
    } else if (load.type === 'concentrated_moment') {
      mz += load.m;
    } else if (load.type === 'distributed') {
      const avgQx = (load.qxStart + load.qxEnd) / 2;
      const avgQy = (load.qyStart + load.qyEnd) / 2;
      const gx = (avgQx * cos - avgQy * sin) * len;
      const gy = (avgQx * sin + avgQy * cos) * len;
      fx += gx;
      fy += gy;
      // only the transverse part has a lever arm about the element start
      mz += n1.x * gy - n1.y * gx + len * len * (load.qyStart + 2 * load.qyEnd) / 6;
    }
  }

  return { fx, fy, mz };
}

// Residuals of global equilibrium: reactions + applied loads
function equilibriumResiduals(model: FrameModel, result: SolverResult) {
  const applied = appliedResultant(model);
  let fx = applied.fx;
  let fy = applied.fy;
  let mz = applied.mz;

  for (const r of result.reactions) {
    const node = model.nodes.find(n => n.id === r.nodeId)!;
    fx += r.Rx;
    fy += r.Ry;
    mz += r.Rm + node.x * r.Ry - node.y * r.Rx;
  }

  return { fx: Math.abs(fx), fy: Math.abs(fy), mz: Math.abs(mz) };
}

const TOLERANCE = 1.0; // 1 Н / 1 Н·м — допуск на невязку равновесия

function checkEquilibrium(model: FrameModel, result: SolverResult) {
  const res = equilibriumResiduals(model, result);
  if (res.fx > TOLERANCE || res.fy > TOLERANCE || res.mz > TOLERANCE) {
    fail(`equilibrium violated: |ΣFx|=${res.fx.toFixed(6)} N, |ΣFy|=${res.fy.toFixed(6)} N, |ΣM|=${res.mz.toFixed(6)} N·m`);
  } else {
    pass(`Equilibrium OK (|ΣFx|=${res.fx.toFixed(6)} N, |ΣFy|=${res.fy.toFixed(6)} N, |ΣM|=${res.mz.toFixed(6)} N·m)`);
  }
}

// ─── Part 1: built-in examples ───

const total = Object.keys(examples).length;

console.log('═══════════════════════════════════════════');
console.log(' FrameSolver CI — Equilibrium verification');
console.log('═══════════════════════════════════════════\n');

for (const [name, model] of Object.entries(examples)) {
  console.log(`▶ ${name}`);

  const result = solve(model);

  // Check 1: solver success
  if (!result.success) {
    fail(`solver returned error — ${result.error}`);
    continue;
  }
  pass(`Solver succeeded (DSI=${result.degreeOfIndeterminacy})`);

  // Check 2: equilibrium — ΣReactions + ΣAppliedLoads ≈ 0 (forces and moments)
  checkEquilibrium(model, result);

  // Check 3: internal forces non-empty
  if (result.elementResults.length === 0) {
    fail('no element results');
  } else {
    const allHaveStations = result.elementResults.every(
      er => er.stations.length > 0 && er.M.length > 0 && er.Q.length > 0 && er.N.length > 0
    );
    if (!allHaveStations) {
      fail('some elements have empty force arrays');
    } else {
      pass(`Internal forces: ${result.elementResults.length} elements, all non-empty`);
    }
  }

  // Check 4: displacements returned for all nodes
  if (result.displacements.length !== model.nodes.length) {
    fail(`expected ${model.nodes.length} displacements, got ${result.displacements.length}`);
  } else {
    pass(`Displacements: ${result.displacements.length} nodes`);
  }

  // Check 5: reactions only at support nodes
  const supportNodes = model.nodes.filter(n => n.support !== 'free');
  if (result.reactions.length !== supportNodes.length) {
    fail(`expected ${supportNodes.length} reactions, got ${result.reactions.length}`);
  } else {
    pass(`Reactions: ${result.reactions.length} support nodes`);
  }

  console.log();
}

// ─── Part 2: reference cases with closed-form answers ───

console.log('═══════════════════════════════════════════');
console.log(' Reference cases (closed-form solutions)');
console.log('═══════════════════════════════════════════\n');

function beam(supportA: 'fixed' | 'pinned', supportB: 'fixed' | 'pinned' | 'roller_x' | 'free', L: number) {
  const model: FrameModel = {
    nodes: [
      { id: 'a', x: 0, y: 0, support: supportA, label: 'A' },
      { id: 'b', x: L, y: 0, support: supportB, label: 'B' },
    ],
    elements: [{ id: 'e', startNodeId: 'a', endNodeId: 'b', E, A, I, label: '1' }],
    loads: [],
  };
  return model;
}

function run(name: string, model: FrameModel) {
  console.log(`▶ ${name}`);
  const result = solve(model);
  if (!result.success) {
    fail(`solver returned error — ${result.error}`);
    console.log();
    return null;
  }
  checkEquilibrium(model, result);
  return result;
}

// Case 1: cantilever L = 4 m, P = 1 kN downward at a = 2 m
{
  const model = beam('fixed', 'free', 4);
  model.loads.push({ id: 'l', type: 'concentrated_force', elementId: 'e', position: 0.5, fx: 0, fy: -1000 });
  const r = run('Консоль, сила 1 кН вниз в середине', model);
  if (r) {
    near('Ry(A)', reactionAt(r, 'a').Ry, 1000, 0.01);
    near('Rm(A)', reactionAt(r, 'a').Rm, 2000, 0.01);
    near('M(0)', forcesOf(r, 'e').M[0], -2000, 0.01);
    // δ = −P·a²·(3L − a) / (6EI)
    const expected = -1000 * 4 * (12 - 2) / (6 * EI);
    near('dy(B), мм', dispAt(r, 'b').dy * 1000, expected * 1000, 1e-6);
    console.log();
  }
}

// Case 2: simply supported beam L = 4 m, q = 10 kN/m downward
{
  const model = beam('pinned', 'roller_x', 4);
  model.loads.push({ id: 'l', type: 'distributed', elementId: 'e', qxStart: 0, qxEnd: 0, qyStart: -10000, qyEnd: -10000 });
  const r = run('Шарнирная балка, q = 10 кН/м вниз', model);
  if (r) {
    near('Ry(A)', reactionAt(r, 'a').Ry, 20000, 0.01);
    near('Ry(B)', reactionAt(r, 'b').Ry, 20000, 0.01);
    const M = forcesOf(r, 'e').M;
    near('M(0)', M[0], 0, 0.01);
    near('M(L/2) = qL²/8', M[10], 20000, 0.01);
    near('M(L)', M[20], 0, 0.01);
    console.log();
  }
}

// Case 3: simply supported beam L = 4 m, couple m = +10 kN·m (CCW) at midspan
{
  const model = beam('pinned', 'roller_x', 4);
  model.loads.push({ id: 'l', type: 'concentrated_moment', elementId: 'e', position: 0.5, m: 10000 });
  const r = run('Шарнирная балка, момент 10 кН·м в середине', model);
  if (r) {
    near('Ry(A) = m/L', reactionAt(r, 'a').Ry, 2500, 0.01);
    near('Ry(B) = −m/L', reactionAt(r, 'b').Ry, -2500, 0.01);
    const M = forcesOf(r, 'e').M;
    near('M(0)', M[0], 0, 0.01);
    near('M(1.8)', M[9], 4500, 0.01);
    near('M(L/2 + 0) = −m/2', M[10], -5000, 0.01);
    near('M(L)', M[20], 0, 0.01);
    console.log();
  }
}

// Case 4: fixed-fixed beam L = 4 m, couple m = +10 kN·m (CCW) at midspan
{
  const model = beam('fixed', 'fixed', 4);
  model.loads.push({ id: 'l', type: 'concentrated_moment', elementId: 'e', position: 0.5, m: 10000 });
  const r = run('Защемлённая балка, момент 10 кН·м в середине', model);
  if (r) {
    near('Ry(A) = 3m/(2L)', reactionAt(r, 'a').Ry, 3750, 0.01);
    near('Ry(B) = −3m/(2L)', reactionAt(r, 'b').Ry, -3750, 0.01);
    near('Rm(A) = m/4', reactionAt(r, 'a').Rm, 2500, 0.01);
    near('Rm(B) = m/4', reactionAt(r, 'b').Rm, 2500, 0.01);
    console.log();
  }
}

// Case 5: bar pinned at both ends, L = 3 m, axial load growing 0 → 1 kN/m
{
  const model = beam('pinned', 'pinned', 3);
  model.loads.push({ id: 'l', type: 'distributed', elementId: 'e', qxStart: 0, qxEnd: 1000, qyStart: 0, qyEnd: 0 });
  const r = run('Стержень, треугольная продольная нагрузка', model);
  if (r) {
    near('Rx(A) = −qL/6', reactionAt(r, 'a').Rx, -500, 0.01);
    near('Rx(B) = −qL/3', reactionAt(r, 'b').Rx, -1000, 0.01);
    const N = forcesOf(r, 'e').N;
    near('N(0)', N[0], 500, 0.01);
    near('N(L)', N[20], -1000, 0.01);
    console.log();
  }
}

// Case 6: portal frame 6 × 4 m, fixed bases, q = 20 kN/m on the beam, equal EI.
// Without axial deformation: M_corner = qL²/(6(k + 2)) = 45 kN·m with k = h/L·(I_b/I_c) = 2/3,
// M_base = 22.5 kN·m, H = 16.875 kN. Tolerances cover the axial-deformation effect.
{
  const model = examples['portal (П-рама)'];
  const r = run('П-рама: сравнение с аналитическим решением', model);
  if (r) {
    near('Ry(A)', reactionAt(r, 'n1').Ry, 60000, 1);
    near('Ry(D)', reactionAt(r, 'n4').Ry, 60000, 1);
    near('Rx(A)', reactionAt(r, 'n1').Rx, 16875, 50);
    near('Rx(D)', reactionAt(r, 'n4').Rx, -16875, 50);
    near('|Rm(A)|', Math.abs(reactionAt(r, 'n1').Rm), 22500, 100);
    const M = forcesOf(r, 'e2').M;
    near('M ригеля в узле B', M[0], -45000, 100);
    near('M ригеля в пролёте', M[10], 45000, 100);
    near('M ригеля в узле C', M[20], -45000, 100);
    if (dispAt(r, 'n2').dy < 0) pass('Узел B смещается вниз');
    else fail('узел B должен смещаться вниз под нагрузкой, направленной вниз');
    console.log();
  }
}

console.log('═══════════════════════════════════════════');
if (failures > 0) {
  console.log(`RESULT: ${failures} failure(s)`);
  process.exit(1);
} else {
  console.log(`RESULT: All ${total} examples and 6 reference cases passed ✓`);
  process.exit(0);
}
