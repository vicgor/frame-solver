// Core data types for frame structural analysis

export type SupportType = 'free' | 'pinned' | 'roller_x' | 'roller_y' | 'fixed';

export interface FrameNode {
  id: string;
  x: number; // meters
  y: number; // meters
  support: SupportType;
  label?: string;
}

export interface FrameElement {
  id: string;
  startNodeId: string;
  endNodeId: string;
  E: number;  // Young's modulus, Pa (default 2.1e11 for steel)
  A: number;  // Cross-section area, m² (default 0.01)
  I: number;  // Moment of inertia, m⁴ (default 8.33e-6)
  label?: string;
}

export type LoadType = 'concentrated_force' | 'concentrated_moment' | 'distributed';

export interface ConcentratedForceLoad {
  id: string;
  type: 'concentrated_force';
  elementId: string;
  position: number; // 0..1 relative to element length
  fx: number; // N, global X
  fy: number; // N, global Y
}

export interface ConcentratedMomentLoad {
  id: string;
  type: 'concentrated_moment';
  elementId: string;
  position: number; // 0..1
  m: number; // N*m
}

export interface DistributedLoad {
  id: string;
  type: 'distributed';
  elementId: string;
  qxStart: number; // N/m, local x (axial)
  qxEnd: number;
  qyStart: number; // N/m, local y (transverse)
  qyEnd: number;
}

export type Load = ConcentratedForceLoad | ConcentratedMomentLoad | DistributedLoad;

export interface FrameModel {
  nodes: FrameNode[];
  elements: FrameElement[];
  loads: Load[];
}

// Solver results
export interface ElementResults {
  elementId: string;
  // arrays of values along the element (0..L), step = L/numPoints
  stations: number[];     // distances from start
  M: number[];            // bending moment
  Q: number[];            // shear force
  N: number[];            // axial force
  // end forces in local coords
  localForces: number[];  // [N1, Q1, M1, N2, Q2, M2]
}

export interface NodeDisplacement {
  nodeId: string;
  dx: number;  // m
  dy: number;  // m
  phi: number; // rad
}

export interface Reaction {
  nodeId: string;
  Rx: number;
  Ry: number;
  Rm: number;
}

export type LogLevel = 'heading' | 'step' | 'substep' | 'matrix' | 'info' | 'result';

export interface SolverLogEntry {
  level: LogLevel;
  text: string;
  details?: string;     // collapsible extra content (matrix, vector)
  timestamp?: number;   // ms from solver start
}

export interface SolverResult {
  success: boolean;
  error?: string;
  elementResults: ElementResults[];
  displacements: NodeDisplacement[];
  reactions: Reaction[];
  degreeOfIndeterminacy: number;
  log: SolverLogEntry[];
}

// UI state
export type EditorTool = 'select' | 'add_node' | 'add_element' | 'add_load' | 'pan';

export interface ViewState {
  offsetX: number;
  offsetY: number;
  scale: number;
}
