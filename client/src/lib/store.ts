/**
 * Simple reactive store for the frame model + solver results
 * Uses React context + useReducer pattern
 */

import { createContext, useContext } from 'react';
import type {
  FrameModel, FrameNode, FrameElement, Load, SolverResult,
  EditorTool, ViewState, SupportType,
} from './types';

export interface AppState {
  model: FrameModel;
  result: SolverResult | null;
  selectedNodeId: string | null;
  selectedElementId: string | null;
  selectedLoadId: string | null;
  tool: EditorTool;
  view: ViewState;
  showM: boolean;
  showQ: boolean;
  showN: boolean;
  showDisp: boolean;
  showReactions: boolean;
  diagramScale: number;
  addElementStartNodeId: string | null;
  defaultE: number;
  defaultA: number;
  defaultI: number;
}

export const defaultState: AppState = {
  model: { nodes: [], elements: [], loads: [] },
  result: null,
  selectedNodeId: null,
  selectedElementId: null,
  selectedLoadId: null,
  tool: 'select',
  view: { offsetX: 400, offsetY: 400, scale: 80 }, // 80 px per meter
  showM: true,
  showQ: false,
  showN: false,
  showDisp: false,
  showReactions: true,
  diagramScale: 1,
  addElementStartNodeId: null,
  defaultE: 2.1e11,
  defaultA: 0.01,
  defaultI: 8.33e-6,
};

export type Action =
  | { type: 'ADD_NODE'; node: FrameNode }
  | { type: 'UPDATE_NODE'; id: string; changes: Partial<FrameNode> }
  | { type: 'DELETE_NODE'; id: string }
  | { type: 'ADD_ELEMENT'; element: FrameElement }
  | { type: 'UPDATE_ELEMENT'; id: string; changes: Partial<FrameElement> }
  | { type: 'DELETE_ELEMENT'; id: string }
  | { type: 'ADD_LOAD'; load: Load }
  | { type: 'UPDATE_LOAD'; id: string; changes: Partial<Load> }
  | { type: 'DELETE_LOAD'; id: string }
  | { type: 'SET_RESULT'; result: SolverResult | null }
  | { type: 'SET_TOOL'; tool: EditorTool }
  | { type: 'SELECT_NODE'; id: string | null }
  | { type: 'SELECT_ELEMENT'; id: string | null }
  | { type: 'SELECT_LOAD'; id: string | null }
  | { type: 'SET_VIEW'; view: Partial<ViewState> }
  | { type: 'TOGGLE_DIAGRAM'; key: 'showM' | 'showQ' | 'showN' | 'showDisp' | 'showReactions' }
  | { type: 'SET_DIAGRAM_SCALE'; scale: number }
  | { type: 'SET_ADD_ELEMENT_START'; nodeId: string | null }
  | { type: 'SET_DEFAULTS'; E?: number; A?: number; I?: number }
  | { type: 'LOAD_MODEL'; model: FrameModel }
  | { type: 'CLEAR_ALL' }
  | { type: 'LOAD_EXAMPLE'; key: string };

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'ADD_NODE':
      return {
        ...state,
        model: { ...state.model, nodes: [...state.model.nodes, action.node] },
        result: null,
      };
    case 'UPDATE_NODE':
      return {
        ...state,
        model: {
          ...state.model,
          nodes: state.model.nodes.map(n =>
            n.id === action.id ? { ...n, ...action.changes } : n
          ),
        },
        result: null,
      };
    case 'DELETE_NODE': {
      const elementsToRemove = state.model.elements
        .filter(e => e.startNodeId === action.id || e.endNodeId === action.id)
        .map(e => e.id);
      return {
        ...state,
        model: {
          nodes: state.model.nodes.filter(n => n.id !== action.id),
          elements: state.model.elements.filter(e => !elementsToRemove.includes(e.id)),
          loads: state.model.loads.filter(l => !elementsToRemove.includes(l.elementId)),
        },
        selectedNodeId: state.selectedNodeId === action.id ? null : state.selectedNodeId,
        result: null,
      };
    }
    case 'ADD_ELEMENT':
      return {
        ...state,
        model: { ...state.model, elements: [...state.model.elements, action.element] },
        result: null,
      };
    case 'UPDATE_ELEMENT':
      return {
        ...state,
        model: {
          ...state.model,
          elements: state.model.elements.map(e =>
            e.id === action.id ? { ...e, ...action.changes } : e
          ),
        },
        result: null,
      };
    case 'DELETE_ELEMENT':
      return {
        ...state,
        model: {
          ...state.model,
          elements: state.model.elements.filter(e => e.id !== action.id),
          loads: state.model.loads.filter(l => l.elementId !== action.id),
        },
        selectedElementId: state.selectedElementId === action.id ? null : state.selectedElementId,
        result: null,
      };
    case 'ADD_LOAD':
      return {
        ...state,
        model: { ...state.model, loads: [...state.model.loads, action.load] },
        result: null,
      };
    case 'UPDATE_LOAD':
      return {
        ...state,
        model: {
          ...state.model,
          loads: state.model.loads.map(l =>
            l.id === action.id ? { ...l, ...action.changes } as Load : l
          ),
        },
        result: null,
      };
    case 'DELETE_LOAD':
      return {
        ...state,
        model: {
          ...state.model,
          loads: state.model.loads.filter(l => l.id !== action.id),
        },
        selectedLoadId: state.selectedLoadId === action.id ? null : state.selectedLoadId,
        result: null,
      };
    case 'SET_RESULT':
      return { ...state, result: action.result };
    case 'SET_TOOL':
      return { ...state, tool: action.tool, addElementStartNodeId: null };
    case 'SELECT_NODE':
      return { ...state, selectedNodeId: action.id, selectedElementId: null, selectedLoadId: null };
    case 'SELECT_ELEMENT':
      return { ...state, selectedElementId: action.id, selectedNodeId: null, selectedLoadId: null };
    case 'SELECT_LOAD':
      return { ...state, selectedLoadId: action.id, selectedNodeId: null, selectedElementId: null };
    case 'SET_VIEW':
      return { ...state, view: { ...state.view, ...action.view } };
    case 'TOGGLE_DIAGRAM':
      return { ...state, [action.key]: !state[action.key] };
    case 'SET_DIAGRAM_SCALE':
      return { ...state, diagramScale: action.scale };
    case 'SET_ADD_ELEMENT_START':
      return { ...state, addElementStartNodeId: action.nodeId };
    case 'SET_DEFAULTS':
      return {
        ...state,
        defaultE: action.E ?? state.defaultE,
        defaultA: action.A ?? state.defaultA,
        defaultI: action.I ?? state.defaultI,
      };
    case 'LOAD_MODEL':
      return { ...state, model: action.model, result: null };
    case 'CLEAR_ALL':
      return { ...defaultState };
    case 'LOAD_EXAMPLE':
      return { ...state, model: getExample(action.key), result: null };
    default:
      return state;
  }
}

// Pre-built examples
function getExample(key: string): FrameModel {
  const E = 2.1e11;
  const A = 0.01;
  const I = 8.33e-6;

  if (key === 'portal') {
    // П-образная рама
    return {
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
    };
  }

  if (key === 'lframe') {
    // Г-образная рама с сосредоточенной силой
    return {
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
    };
  }

  if (key === 'continuous_beam') {
    // Неразрезная балка на 3 опорах
    return {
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
    };
  }

  // Default: portal frame
  return getExample('portal');
}

export type AppDispatch = React.Dispatch<Action>;

export const AppStateContext = createContext<AppState>(defaultState);
export const AppDispatchContext = createContext<AppDispatch>(() => {});

export function useAppState() {
  return useContext(AppStateContext);
}

export function useAppDispatch() {
  return useContext(AppDispatchContext);
}

let nextId = 1;
export function genId(prefix: string = 'id'): string {
  return `${prefix}_${nextId++}_${Date.now().toString(36)}`;
}
