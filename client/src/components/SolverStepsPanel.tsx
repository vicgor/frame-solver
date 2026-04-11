import { useState } from 'react';
import { useAppState } from '@/lib/store';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ChevronRight, ChevronDown } from 'lucide-react';
import type { SolverLogEntry } from '@/lib/types';

export default function SolverStepsPanel() {
  const state = useAppState();
  const { result } = state;

  if (!result) {
    return (
      <div className="p-4 text-sm text-muted-foreground">
        Нажмите «Расчёт» для просмотра протокола
      </div>
    );
  }

  if (!result.log || result.log.length === 0) {
    return (
      <div className="p-4 text-sm text-muted-foreground">
        Протокол расчёта недоступен
      </div>
    );
  }

  return (
    <ScrollArea className="h-full">
      <div className="p-3 space-y-0.5" data-testid="solver-steps">
        {result.log.map((entry, i) => (
          <LogEntryRow key={i} entry={entry} />
        ))}
      </div>
    </ScrollArea>
  );
}

function LogEntryRow({ entry }: { entry: SolverLogEntry }) {
  const [expanded, setExpanded] = useState(false);
  const hasDetails = !!entry.details;

  const levelStyles: Record<string, string> = {
    heading: 'font-semibold text-xs text-foreground bg-muted/50 rounded px-2 py-1.5 mt-2',
    step: 'text-xs text-foreground pl-2 py-0.5',
    substep: 'text-xs text-muted-foreground pl-4 py-0.5',
    matrix: 'text-xs text-muted-foreground pl-4 py-0.5',
    info: 'text-xs text-muted-foreground pl-2 py-0.5 italic',
    result: 'text-xs text-primary font-medium pl-2 py-0.5',
  };

  const levelIcons: Record<string, string> = {
    heading: '▸',
    step: '•',
    substep: '◦',
    matrix: '⊞',
    info: 'ℹ',
    result: '✓',
  };

  return (
    <div className={levelStyles[entry.level] || 'text-xs pl-2 py-0.5'}>
      <div
        className={`flex items-start gap-1.5 ${hasDetails ? 'cursor-pointer select-none' : ''}`}
        onClick={() => hasDetails && setExpanded(!expanded)}
        data-testid={`log-entry-${entry.level}`}
      >
        {hasDetails ? (
          expanded ? (
            <ChevronDown className="w-3 h-3 mt-0.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="w-3 h-3 mt-0.5 shrink-0 text-muted-foreground" />
          )
        ) : (
          <span className="w-3 text-center shrink-0 text-muted-foreground opacity-60">
            {levelIcons[entry.level] || '·'}
          </span>
        )}
        <span className="leading-relaxed break-words">
          {entry.text}
          {entry.timestamp !== undefined && entry.level === 'heading' && (
            <span className="ml-2 text-muted-foreground font-normal opacity-50">
              {entry.timestamp}ms
            </span>
          )}
        </span>
      </div>

      {hasDetails && expanded && (
        <pre className="mt-1 ml-4 p-2 text-[10px] leading-tight font-mono bg-muted/40 rounded border overflow-x-auto whitespace-pre max-h-64 overflow-y-auto text-muted-foreground">
          {entry.details}
        </pre>
      )}
    </div>
  );
}
