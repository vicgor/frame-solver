import { useReducer, useState, useEffect } from 'react';
import { AppStateContext, AppDispatchContext, reducer, defaultState } from '@/lib/store';
import FrameCanvas from '@/components/FrameCanvas';
import Toolbar from '@/components/Toolbar';
import PropertiesPanel from '@/components/PropertiesPanel';
import ResultsPanel from '@/components/ResultsPanel';
import ReportExport from '@/components/ReportExport';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Sun, Moon } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function Home() {
  const [state, dispatch] = useReducer(reducer, defaultState);
  const [isDark, setIsDark] = useState(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  return (
    <AppStateContext.Provider value={state}>
      <AppDispatchContext.Provider value={dispatch}>
        <div className="h-screen flex flex-col bg-background text-foreground">
          {/* Header */}
          <header className="flex items-center justify-between px-4 py-2 border-b bg-card">
            <div className="flex items-center gap-3">
              <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-label="FrameSolver">
                <rect x="2" y="22" width="28" height="3" rx="1" fill="currentColor" opacity="0.3" />
                <path d="M6 22V8M26 22V8M6 8H26" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="6" cy="22" r="2.5" fill="currentColor" />
                <circle cx="26" cy="22" r="2.5" fill="currentColor" />
                <circle cx="6" cy="8" r="2" fill="currentColor" />
                <circle cx="26" cy="8" r="2" fill="currentColor" />
                <path d="M10 8V4M16 8V3M22 8V4" stroke="hsl(var(--primary))" strokeWidth="1.5" strokeLinecap="round" />
                <path d="M8 4L24 3" stroke="hsl(var(--primary))" strokeWidth="1" strokeDasharray="2 2" />
              </svg>
              <div>
                <h1 className="text-sm font-semibold leading-none">FrameSolver</h1>
                <p className="text-[10px] text-muted-foreground leading-tight">Расчёт статически неопределимых рам</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ReportExport />
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                data-testid="toggle-theme"
                onClick={() => setIsDark(!isDark)}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </Button>
            </div>
          </header>

          {/* Toolbar */}
          <Toolbar />

          {/* Main content */}
          <div className="flex-1 flex overflow-hidden">
            {/* Canvas */}
            <div className="flex-1 relative" data-testid="canvas-container">
              <FrameCanvas />
              {/* Status bar */}
              <div className="absolute bottom-0 left-0 right-0 bg-card/90 backdrop-blur-sm border-t px-3 py-1 flex items-center gap-4 text-xs text-muted-foreground">
                <span>Узлов: {state.model.nodes.length}</span>
                <span>Стержней: {state.model.elements.length}</span>
                <span>Нагрузок: {state.model.loads.length}</span>
                <span>Масштаб: {state.view.scale.toFixed(0)} px/м</span>
                {state.tool === 'add_element' && state.addElementStartNodeId && (
                  <span className="text-primary font-medium">Выберите второй узел стержня</span>
                )}
              </div>
            </div>

            {/* Right panel */}
            <div className="w-72 border-l bg-card flex flex-col overflow-hidden">
              <Tabs defaultValue="props" className="flex-1 flex flex-col overflow-hidden">
                <TabsList className="w-full grid grid-cols-2 h-9 rounded-none border-b shrink-0">
                  <TabsTrigger value="props" className="text-xs rounded-none" data-testid="tab-props">
                    Свойства
                  </TabsTrigger>
                  <TabsTrigger value="results" className="text-xs rounded-none" data-testid="tab-results">
                    Результаты
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="props" className="flex-1 overflow-auto mt-0">
                  <PropertiesPanel />
                </TabsContent>
                <TabsContent value="results" className="flex-1 overflow-auto mt-0">
                  <ResultsPanel />
                </TabsContent>
              </Tabs>
            </div>
          </div>
        </div>
      </AppDispatchContext.Provider>
    </AppStateContext.Provider>
  );
}
