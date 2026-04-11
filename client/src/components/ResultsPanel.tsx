import { useAppState } from '@/lib/store';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import SolverStepsPanel from './SolverStepsPanel';

export default function ResultsPanel() {
  const state = useAppState();
  const { result, model } = state;

  if (!result) {
    return (
      <div className="p-4 text-sm text-muted-foreground">
        Нажмите «Расчёт» для получения результатов
      </div>
    );
  }

  if (!result.success) {
    return (
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-destructive mb-2">
          <AlertCircle className="w-4 h-4" />
          <span className="font-medium text-sm">Ошибка расчёта</span>
        </div>
        <p className="text-sm text-muted-foreground">{result.error}</p>
        {result.log && result.log.length > 0 && (
          <div className="mt-3">
            <div className="text-xs font-medium text-muted-foreground mb-2">Протокол:</div>
            <SolverStepsPanel />
          </div>
        )}
      </div>
    );
  }

  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-4">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-green-500" />
          <span className="font-medium text-sm text-foreground">Расчёт выполнен</span>
          <Badge variant="secondary" className="text-xs">
            СН: {result.degreeOfIndeterminacy}
          </Badge>
        </div>

        <Tabs defaultValue="reactions" className="w-full">
          <TabsList className="w-full grid grid-cols-4 h-8">
            <TabsTrigger value="reactions" className="text-xs" data-testid="tab-reactions">Реакции</TabsTrigger>
            <TabsTrigger value="forces" className="text-xs" data-testid="tab-forces">Усилия</TabsTrigger>
            <TabsTrigger value="displacements" className="text-xs" data-testid="tab-displacements">Перемещ.</TabsTrigger>
            <TabsTrigger value="steps" className="text-xs" data-testid="tab-steps">Шаги</TabsTrigger>
          </TabsList>

          <TabsContent value="reactions" className="mt-3">
            <div className="space-y-2">
              {result.reactions.map(r => {
                const node = model.nodes.find(n => n.id === r.nodeId);
                return (
                  <div key={r.nodeId} className="border rounded-md p-2 bg-card text-xs" data-testid={`reaction-${r.nodeId}`}>
                    <div className="font-medium mb-1">{node?.label || r.nodeId}</div>
                    <div className="grid grid-cols-3 gap-1">
                      {Math.abs(r.Rx) > 0.01 && (
                        <div>
                          <span className="text-muted-foreground">Rx:</span>{' '}
                          <span className="font-mono">{(r.Rx / 1000).toFixed(3)} kN</span>
                        </div>
                      )}
                      {Math.abs(r.Ry) > 0.01 && (
                        <div>
                          <span className="text-muted-foreground">Ry:</span>{' '}
                          <span className="font-mono">{(r.Ry / 1000).toFixed(3)} kN</span>
                        </div>
                      )}
                      {Math.abs(r.Rm) > 0.01 && (
                        <div>
                          <span className="text-muted-foreground">M:</span>{' '}
                          <span className="font-mono">{(r.Rm / 1000).toFixed(3)} kN·m</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent value="forces" className="mt-3">
            <div className="space-y-2">
              {result.elementResults.map(er => {
                const elem = model.elements.find(e => e.id === er.elementId);
                const maxM = Math.max(...er.M.map(Math.abs));
                const maxQ = Math.max(...er.Q.map(Math.abs));
                const maxN = Math.max(...er.N.map(Math.abs));
                return (
                  <div key={er.elementId} className="border rounded-md p-2 bg-card text-xs" data-testid={`forces-${er.elementId}`}>
                    <div className="font-medium mb-1">Стержень {elem?.label || er.elementId}</div>
                    <div className="grid grid-cols-3 gap-1">
                      <div>
                        <span className="text-red-500">M<sub>max</sub>:</span>{' '}
                        <span className="font-mono">{(maxM / 1000).toFixed(3)} kN·m</span>
                      </div>
                      <div>
                        <span className="text-blue-500">Q<sub>max</sub>:</span>{' '}
                        <span className="font-mono">{(maxQ / 1000).toFixed(3)} kN</span>
                      </div>
                      <div>
                        <span className="text-green-500">N<sub>max</sub>:</span>{' '}
                        <span className="font-mono">{(maxN / 1000).toFixed(3)} kN</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </TabsContent>

          <TabsContent value="displacements" className="mt-3">
            <div className="space-y-2">
              {result.displacements.map(d => {
                const node = model.nodes.find(n => n.id === d.nodeId);
                return (
                  <div key={d.nodeId} className="border rounded-md p-2 bg-card text-xs" data-testid={`disp-${d.nodeId}`}>
                    <div className="font-medium mb-1">{node?.label || d.nodeId}</div>
                    <div className="grid grid-cols-3 gap-1">
                      <div>
                        <span className="text-muted-foreground">δx:</span>{' '}
                        <span className="font-mono">{(d.dx * 1000).toFixed(4)} мм</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">δy:</span>{' '}
                        <span className="font-mono">{(d.dy * 1000).toFixed(4)} мм</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">φ:</span>{' '}
                        <span className="font-mono">{(d.phi * 1000).toFixed(4)} мрад</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </TabsContent>
          <TabsContent value="steps" className="mt-3">
            <SolverStepsPanel />
          </TabsContent>
        </Tabs>
      </div>
    </ScrollArea>
  );
}
