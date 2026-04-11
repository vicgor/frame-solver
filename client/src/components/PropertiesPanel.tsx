import { useAppState, useAppDispatch, genId } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Trash2, Plus } from 'lucide-react';
import type { SupportType, Load } from '@/lib/types';

export default function PropertiesPanel() {
  const state = useAppState();
  const dispatch = useAppDispatch();

  const selectedNode = state.model.nodes.find(n => n.id === state.selectedNodeId);
  const selectedElement = state.model.elements.find(e => e.id === state.selectedElementId);
  const selectedLoad = state.model.loads.find(l => l.id === state.selectedLoadId);

  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-4">
        <h3 className="font-semibold text-sm text-foreground">Свойства</h3>

        {selectedNode && (
          <div className="space-y-3" data-testid="node-properties">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Узел {selectedNode.label || selectedNode.id}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">X (м)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={selectedNode.x}
                  data-testid="input-node-x"
                  onChange={e => dispatch({
                    type: 'UPDATE_NODE',
                    id: selectedNode.id,
                    changes: { x: parseFloat(e.target.value) || 0 },
                  })}
                  className="h-8 text-sm"
                />
              </div>
              <div>
                <Label className="text-xs">Y (м)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={selectedNode.y}
                  data-testid="input-node-y"
                  onChange={e => dispatch({
                    type: 'UPDATE_NODE',
                    id: selectedNode.id,
                    changes: { y: parseFloat(e.target.value) || 0 },
                  })}
                  className="h-8 text-sm"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs">Метка</Label>
              <Input
                value={selectedNode.label || ''}
                data-testid="input-node-label"
                onChange={e => dispatch({
                  type: 'UPDATE_NODE',
                  id: selectedNode.id,
                  changes: { label: e.target.value },
                })}
                className="h-8 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs">Тип опоры</Label>
              <Select
                value={selectedNode.support}
                onValueChange={(v: SupportType) => dispatch({
                  type: 'UPDATE_NODE',
                  id: selectedNode.id,
                  changes: { support: v },
                })}
              >
                <SelectTrigger className="h-8 text-sm" data-testid="select-support">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="free">Свободный</SelectItem>
                  <SelectItem value="pinned">Шарнирная опора</SelectItem>
                  <SelectItem value="roller_x">Катковая (своб. X)</SelectItem>
                  <SelectItem value="roller_y">Катковая (своб. Y)</SelectItem>
                  <SelectItem value="fixed">Жёсткая заделка</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button
              variant="destructive"
              size="sm"
              className="w-full"
              data-testid="button-delete-node"
              onClick={() => dispatch({ type: 'DELETE_NODE', id: selectedNode.id })}
            >
              <Trash2 className="w-3 h-3 mr-1" /> Удалить узел
            </Button>
          </div>
        )}

        {selectedElement && (
          <div className="space-y-3" data-testid="element-properties">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Стержень {selectedElement.label || selectedElement.id}
            </div>

            <div>
              <Label className="text-xs">Метка</Label>
              <Input
                value={selectedElement.label || ''}
                data-testid="input-elem-label"
                onChange={e => dispatch({
                  type: 'UPDATE_ELEMENT',
                  id: selectedElement.id,
                  changes: { label: e.target.value },
                })}
                className="h-8 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs">E (Па)</Label>
              <Input
                type="number"
                value={selectedElement.E}
                data-testid="input-elem-E"
                onChange={e => dispatch({
                  type: 'UPDATE_ELEMENT',
                  id: selectedElement.id,
                  changes: { E: parseFloat(e.target.value) || 0 },
                })}
                className="h-8 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs">A (м²)</Label>
              <Input
                type="number"
                step="0.001"
                value={selectedElement.A}
                data-testid="input-elem-A"
                onChange={e => dispatch({
                  type: 'UPDATE_ELEMENT',
                  id: selectedElement.id,
                  changes: { A: parseFloat(e.target.value) || 0 },
                })}
                className="h-8 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs">I (м⁴)</Label>
              <Input
                type="number"
                step="0.000001"
                value={selectedElement.I}
                data-testid="input-elem-I"
                onChange={e => dispatch({
                  type: 'UPDATE_ELEMENT',
                  id: selectedElement.id,
                  changes: { I: parseFloat(e.target.value) || 0 },
                })}
                className="h-8 text-sm"
              />
            </div>

            <Separator />

            <div className="text-xs font-medium text-muted-foreground">Добавить нагрузку</div>

            <div className="flex gap-1 flex-wrap">
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-7"
                data-testid="button-add-force"
                onClick={() => dispatch({
                  type: 'ADD_LOAD',
                  load: {
                    id: genId('l'),
                    type: 'concentrated_force',
                    elementId: selectedElement.id,
                    position: 0.5,
                    fx: 0,
                    fy: -10000,
                  },
                })}
              >
                <Plus className="w-3 h-3 mr-0.5" /> Сила
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-7"
                data-testid="button-add-moment"
                onClick={() => dispatch({
                  type: 'ADD_LOAD',
                  load: {
                    id: genId('l'),
                    type: 'concentrated_moment',
                    elementId: selectedElement.id,
                    position: 0.5,
                    m: 10000,
                  },
                })}
              >
                <Plus className="w-3 h-3 mr-0.5" /> Момент
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-7"
                data-testid="button-add-distributed"
                onClick={() => dispatch({
                  type: 'ADD_LOAD',
                  load: {
                    id: genId('l'),
                    type: 'distributed',
                    elementId: selectedElement.id,
                    qxStart: 0,
                    qxEnd: 0,
                    qyStart: -10000,
                    qyEnd: -10000,
                  },
                })}
              >
                <Plus className="w-3 h-3 mr-0.5" /> Распред.
              </Button>
            </div>

            {/* Loads on this element */}
            {state.model.loads
              .filter(l => l.elementId === selectedElement.id)
              .map(load => (
                <LoadEditor key={load.id} load={load} />
              ))}

            <Button
              variant="destructive"
              size="sm"
              className="w-full"
              data-testid="button-delete-element"
              onClick={() => dispatch({ type: 'DELETE_ELEMENT', id: selectedElement.id })}
            >
              <Trash2 className="w-3 h-3 mr-1" /> Удалить стержень
            </Button>
          </div>
        )}

        {selectedLoad && !selectedElement && (
          <LoadEditor load={selectedLoad} showDelete />
        )}

        {!selectedNode && !selectedElement && !selectedLoad && (
          <div className="text-sm text-muted-foreground">
            Выберите узел или стержень для редактирования свойств
          </div>
        )}
      </div>
    </ScrollArea>
  );
}

function LoadEditor({ load, showDelete }: { load: Load; showDelete?: boolean }) {
  const dispatch = useAppDispatch();

  return (
    <div className="border rounded-md p-2 space-y-2 bg-card" data-testid={`load-${load.id}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">
          {load.type === 'concentrated_force' && 'Сосредоточенная сила'}
          {load.type === 'concentrated_moment' && 'Сосредоточенный момент'}
          {load.type === 'distributed' && 'Распределённая нагрузка'}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 w-6 p-0"
          data-testid={`button-delete-load-${load.id}`}
          onClick={() => dispatch({ type: 'DELETE_LOAD', id: load.id })}
        >
          <Trash2 className="w-3 h-3" />
        </Button>
      </div>

      {load.type === 'concentrated_force' && (
        <>
          <div>
            <Label className="text-xs">Позиция (0..1)</Label>
            <Input
              type="number"
              min="0"
              max="1"
              step="0.1"
              value={load.position}
              onChange={e => dispatch({
                type: 'UPDATE_LOAD',
                id: load.id,
                changes: { position: parseFloat(e.target.value) || 0 },
              })}
              className="h-7 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="text-xs">Fx (Н)</Label>
              <Input
                type="number"
                value={load.fx}
                onChange={e => dispatch({
                  type: 'UPDATE_LOAD',
                  id: load.id,
                  changes: { fx: parseFloat(e.target.value) || 0 },
                })}
                className="h-7 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">Fy (Н)</Label>
              <Input
                type="number"
                value={load.fy}
                onChange={e => dispatch({
                  type: 'UPDATE_LOAD',
                  id: load.id,
                  changes: { fy: parseFloat(e.target.value) || 0 },
                })}
                className="h-7 text-xs"
              />
            </div>
          </div>
        </>
      )}

      {load.type === 'concentrated_moment' && (
        <>
          <div>
            <Label className="text-xs">Позиция (0..1)</Label>
            <Input
              type="number"
              min="0"
              max="1"
              step="0.1"
              value={load.position}
              onChange={e => dispatch({
                type: 'UPDATE_LOAD',
                id: load.id,
                changes: { position: parseFloat(e.target.value) || 0 },
              })}
              className="h-7 text-xs"
            />
          </div>
          <div>
            <Label className="text-xs">M (Н·м)</Label>
            <Input
              type="number"
              value={load.m}
              onChange={e => dispatch({
                type: 'UPDATE_LOAD',
                id: load.id,
                changes: { m: parseFloat(e.target.value) || 0 },
              })}
              className="h-7 text-xs"
            />
          </div>
        </>
      )}

      {load.type === 'distributed' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="text-xs">qy нач. (Н/м)</Label>
              <Input
                type="number"
                value={load.qyStart}
                onChange={e => dispatch({
                  type: 'UPDATE_LOAD',
                  id: load.id,
                  changes: { qyStart: parseFloat(e.target.value) || 0 },
                })}
                className="h-7 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">qy кон. (Н/м)</Label>
              <Input
                type="number"
                value={load.qyEnd}
                onChange={e => dispatch({
                  type: 'UPDATE_LOAD',
                  id: load.id,
                  changes: { qyEnd: parseFloat(e.target.value) || 0 },
                })}
                className="h-7 text-xs"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="text-xs">qx нач. (Н/м)</Label>
              <Input
                type="number"
                value={load.qxStart}
                onChange={e => dispatch({
                  type: 'UPDATE_LOAD',
                  id: load.id,
                  changes: { qxStart: parseFloat(e.target.value) || 0 },
                })}
                className="h-7 text-xs"
              />
            </div>
            <div>
              <Label className="text-xs">qx кон. (Н/м)</Label>
              <Input
                type="number"
                value={load.qxEnd}
                onChange={e => dispatch({
                  type: 'UPDATE_LOAD',
                  id: load.id,
                  changes: { qxEnd: parseFloat(e.target.value) || 0 },
                })}
                className="h-7 text-xs"
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
