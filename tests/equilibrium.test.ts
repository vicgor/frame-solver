/**
 * CI test: equilibrium check on 3 built-in examples.
 *
 * Runs `solve()` on portal frame, L-frame, and continuous beam,
 * then verifies:
 *   1. Solver succeeds (result.success === true)
 *   2. Sum of reaction forces + applied loads ≈ 0 (|ΣFx| < ε, |ΣFy| < ε)
 *   3. Internal forces arrays are non-empty
 *
 * Usage: npx tsx tests/equilibrium.test.ts
 * Exit code 0 = all pass, 1 = failure
 */

import { solve } from '../client/src/lib/solver';
import type { FrameModel, SolverResult, Load } from '../client/src/lib/types';

// ─── Built-in examples (same as store.ts) ───

const E = 2.1e11;
const A = 0.01;
const I = 8.33e-6;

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

// ─── Equilibrium check ───

function computeAppliedForces(
  model: FrameModel,
): { totalFx: number; totalFy: number } {
  let totalFx = 0;
  let totalFy = 0;

  for (const load of model.loads) {
    if (load.type === 'concentrated_force') {
      totalFx += load.fx;
      totalFy += load.fy;
    } else if (load.type === 'distributed') {
      const elem = model.elements.find(e => e.id === load.elementId);
      if (!elem) continue;
      const n1 = model.nodes.find(n => n.id === elem.startNodeId)!;
      const n2 = model.nodes.find(n => n.id === elem.endNodeId)!;
      const dx = n2.x - n1.x;
      const dy = n2.y - n1.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      const cos = dx / len;
      const sin = dy / len;
      const avgQx = (load.qxStart + load.qxEnd) / 2;
      const avgQy = (load.qyStart + load.qyEnd) / 2;
      totalFx += (avgQx * cos - avgQy * sin) * len;
      totalFy += (avgQx * sin + avgQy * cos) * len;
    }
  }

  return { totalFx, totalFy };
}

// ─── Run tests ───

const TOLERANCE = 1.0; // 1 N — допуск на невязку равновесия

let failures = 0;
const total = Object.keys(examples).length;

console.log('═══════════════════════════════════════════');
console.log(' FrameSolver CI — Equilibrium verification');
console.log('═══════════════════════════════════════════\n');

for (const [name, model] of Object.entries(examples)) {
  console.log(`▶ ${name}`);

  const result = solve(model);

  // Check 1: solver success
  if (!result.success) {
    console.log(`  ✗ FAIL: solver returned error — ${result.error}`);
    failures++;
    continue;
  }
  console.log(`  ✓ Solver succeeded (DSI=${result.degreeOfIndeterminacy})`);

  // Check 2: equilibrium — ΣReactions ≈ ΣAppliedLoads
  // In DSM: R = K·U at constrained DOFs = forces structure exerts on supports
  // By Newton's 3rd law, support reactions = -R. For equilibrium: ΣR = ΣP_applied.
  let sumRx = 0, sumRy = 0;
  for (const r of result.reactions) {
    sumRx += r.Rx;
    sumRy += r.Ry;
  }

  const applied = computeAppliedForces(model);
  const residualFx = Math.abs(sumRx - applied.totalFx);
  const residualFy = Math.abs(sumRy - applied.totalFy);

  if (residualFx > TOLERANCE || residualFy > TOLERANCE) {
    console.log(`  ✗ FAIL: equilibrium violated`);
    console.log(`    ΣFx residual = ${residualFx.toFixed(6)} N (limit ${TOLERANCE} N)`);
    console.log(`    ΣFy residual = ${residualFy.toFixed(6)} N (limit ${TOLERANCE} N)`);
    failures++;
  } else {
    console.log(`  ✓ Equilibrium OK (|ΔFx|=${residualFx.toFixed(6)} N, |ΔFy|=${residualFy.toFixed(6)} N)`);
  }

  // Check 3: internal forces non-empty
  if (result.elementResults.length === 0) {
    console.log('  ✗ FAIL: no element results');
    failures++;
  } else {
    const allHaveStations = result.elementResults.every(
      er => er.stations.length > 0 && er.M.length > 0 && er.Q.length > 0 && er.N.length > 0
    );
    if (!allHaveStations) {
      console.log('  ✗ FAIL: some elements have empty force arrays');
      failures++;
    } else {
      console.log(`  ✓ Internal forces: ${result.elementResults.length} elements, all non-empty`);
    }
  }

  // Check 4: displacements returned for all nodes
  if (result.displacements.length !== model.nodes.length) {
    console.log(`  ✗ FAIL: expected ${model.nodes.length} displacements, got ${result.displacements.length}`);
    failures++;
  } else {
    console.log(`  ✓ Displacements: ${result.displacements.length} nodes`);
  }

  // Check 5: reactions only at support nodes
  const supportNodes = model.nodes.filter(n => n.support !== 'free');
  if (result.reactions.length !== supportNodes.length) {
    console.log(`  ✗ FAIL: expected ${supportNodes.length} reactions, got ${result.reactions.length}`);
    failures++;
  } else {
    console.log(`  ✓ Reactions: ${result.reactions.length} support nodes`);
  }

  console.log();
}

console.log('═══════════════════════════════════════════');
if (failures > 0) {
  console.log(`RESULT: ${failures} failure(s) in ${total} examples`);
  process.exit(1);
} else {
  console.log(`RESULT: All ${total} examples passed ✓`);
  process.exit(0);
}
