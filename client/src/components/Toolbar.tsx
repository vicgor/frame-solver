import { useAppState, useAppDispatch } from '@/lib/store';
import { solve } from '@/lib/solver';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  MousePointer2, CircleDot, Minus, Move, Play,
  RotateCcw, Download, Upload, Eraser,
} from 'lucide-react';
import type { EditorTool } from '@/lib/types';

export default function Toolbar() {
  const state = useAppState();
  const dispatch = useAppDispatch();

  const tools: { tool: EditorTool; icon: any; label: string }[] = [
    { tool: 'select', icon: MousePointer2, label: 'Выбор' },
    { tool: 'add_node', icon: CircleDot, label: 'Узел' },
    { tool: 'add_element', icon: Minus, label: 'Стержень' },
    { tool: 'pan', icon: Move, label: 'Перемещение' },
  ];

  const handleSolve = () => {
    const result = solve(state.model);
    dispatch({ type: 'SET_RESULT', result });
  };

  const handleExport = () => {
    const data = JSON.stringify(state.model, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'frame-model.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const model = JSON.parse(ev.target?.result as string);
          dispatch({ type: 'LOAD_MODEL', model });
        } catch {
          alert('Ошибка чтения файла');
        }
      };
      reader.readAsText(file);
    };
    input.click();
  };

  return (
    <div className="flex items-center gap-1 px-3 py-2 border-b bg-card/80 backdrop-blur-sm flex-wrap">
      {/* Drawing tools */}
      <div className="flex items-center gap-0.5">
        {tools.map(({ tool, icon: Icon, label }) => (
          <Tooltip key={tool}>
            <TooltipTrigger asChild>
              <Button
                variant={state.tool === tool ? 'default' : 'ghost'}
                size="sm"
                className="h-8 w-8 p-0"
                data-testid={`tool-${tool}`}
                onClick={() => dispatch({ type: 'SET_TOOL', tool })}
              >
                <Icon className="w-4 h-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom"><p>{label}</p></TooltipContent>
          </Tooltip>
        ))}
      </div>

      <Separator orientation="vertical" className="h-6 mx-1" />

      {/* Solve */}
      <Button
        size="sm"
        className="h-8 gap-1 font-medium"
        data-testid="button-solve"
        onClick={handleSolve}
      >
        <Play className="w-3.5 h-3.5" /> Расчёт
      </Button>

      {state.result && (
        <Badge
          variant={state.result.success ? 'default' : 'destructive'}
          className="text-xs ml-1"
        >
          {state.result.success
            ? `СН: ${state.result.degreeOfIndeterminacy}`
            : 'Ошибка'
          }
        </Badge>
      )}

      <Separator orientation="vertical" className="h-6 mx-1" />

      {/* Diagram toggles */}
      <div className="flex items-center gap-0.5">
        {[
          { key: 'showM' as const, label: 'M', color: 'text-red-500' },
          { key: 'showQ' as const, label: 'Q', color: 'text-blue-500' },
          { key: 'showN' as const, label: 'N', color: 'text-green-500' },
          { key: 'showDisp' as const, label: 'Δ', color: 'text-purple-500' },
          { key: 'showReactions' as const, label: 'R', color: 'text-orange-500' },
        ].map(({ key, label, color }) => (
          <Button
            key={key}
            variant={state[key] ? 'secondary' : 'ghost'}
            size="sm"
            className={`h-7 w-7 p-0 font-bold text-xs ${state[key] ? color : ''}`}
            data-testid={`toggle-${key}`}
            onClick={() => dispatch({ type: 'TOGGLE_DIAGRAM', key })}
          >
            {label}
          </Button>
        ))}
      </div>

      {/* Diagram scale */}
      <div className="flex items-center gap-2 ml-2">
        <span className="text-xs text-muted-foreground whitespace-nowrap">Масштаб:</span>
        <Slider
          value={[state.diagramScale]}
          min={0.1}
          max={5}
          step={0.1}
          className="w-24"
          data-testid="slider-diagram-scale"
          onValueChange={([v]) => dispatch({ type: 'SET_DIAGRAM_SCALE', scale: v })}
        />
        <span className="text-xs text-muted-foreground w-8">{state.diagramScale.toFixed(1)}</span>
      </div>

      <div className="flex-1" />

      {/* Examples */}
      <div className="flex items-center gap-0.5">
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs"
          data-testid="example-portal"
          onClick={() => dispatch({ type: 'LOAD_EXAMPLE', key: 'portal' })}
        >
          П-рама
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs"
          data-testid="example-lframe"
          onClick={() => dispatch({ type: 'LOAD_EXAMPLE', key: 'lframe' })}
        >
          Г-рама
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs"
          data-testid="example-beam"
          onClick={() => dispatch({ type: 'LOAD_EXAMPLE', key: 'continuous_beam' })}
        >
          Балка
        </Button>
      </div>

      <Separator orientation="vertical" className="h-6 mx-1" />

      {/* File ops */}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" data-testid="button-import" onClick={handleImport}>
            <Upload className="w-4 h-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent><p>Импорт JSON</p></TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" data-testid="button-export" onClick={handleExport}>
            <Download className="w-4 h-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent><p>Экспорт JSON</p></TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" data-testid="button-clear" onClick={() => dispatch({ type: 'CLEAR_ALL' })}>
            <Eraser className="w-4 h-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent><p>Очистить всё</p></TooltipContent>
      </Tooltip>
    </div>
  );
}
