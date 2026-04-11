import { useAppState } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { FileText } from 'lucide-react';

export default function ReportExport() {
  const state = useAppState();

  const handleExportReport = () => {
    const { model, result } = state;
    if (!result?.success) return;

    const lines: string[] = [];
    const hr = '═'.repeat(60);
    const hr2 = '─'.repeat(60);

    lines.push(hr);
    lines.push('  ОТЧЁТ О РАСЧЁТЕ РАМНОЙ КОНСТРУКЦИИ');
    lines.push('  Метод: Метод перемещений (Direct Stiffness Method)');
    lines.push(`  Дата: ${new Date().toLocaleDateString('ru-RU')} ${new Date().toLocaleTimeString('ru-RU')}`);
    lines.push(hr);
    lines.push('');

    lines.push('1. ИСХОДНЫЕ ДАННЫЕ');
    lines.push(hr2);
    lines.push('');

    lines.push('  1.1 Узлы:');
    lines.push(`  ${'№'.padEnd(6)} ${'X (м)'.padEnd(10)} ${'Y (м)'.padEnd(10)} ${'Опора'.padEnd(20)}`);
    for (const n of model.nodes) {
      const supportNames: Record<string, string> = {
        free: 'Свободный', pinned: 'Шарнирная', roller_x: 'Катковая (X)',
        roller_y: 'Катковая (Y)', fixed: 'Заделка',
      };
      lines.push(`  ${(n.label || n.id).padEnd(6)} ${n.x.toFixed(2).padEnd(10)} ${n.y.toFixed(2).padEnd(10)} ${(supportNames[n.support] || n.support).padEnd(20)}`);
    }
    lines.push('');

    lines.push('  1.2 Стержни:');
    lines.push(`  ${'№'.padEnd(6)} ${'Нач.'.padEnd(6)} ${'Кон.'.padEnd(6)} ${'E (ГПа)'.padEnd(12)} ${'A (см²)'.padEnd(12)} ${'I (см⁴)'.padEnd(12)}`);
    for (const e of model.elements) {
      const n1 = model.nodes.find(n => n.id === e.startNodeId);
      const n2 = model.nodes.find(n => n.id === e.endNodeId);
      lines.push(`  ${(e.label || e.id).padEnd(6)} ${(n1?.label || e.startNodeId).padEnd(6)} ${(n2?.label || e.endNodeId).padEnd(6)} ${(e.E / 1e9).toFixed(1).padEnd(12)} ${(e.A * 1e4).toFixed(2).padEnd(12)} ${(e.I * 1e8).toFixed(2).padEnd(12)}`);
    }
    lines.push('');

    lines.push('  1.3 Нагрузки:');
    for (const l of model.loads) {
      const elem = model.elements.find(e => e.id === l.elementId);
      const eName = elem?.label || l.elementId;
      if (l.type === 'concentrated_force') {
        lines.push(`  Стержень ${eName}: Сосредоточенная сила @ ${(l.position * 100).toFixed(0)}% | Fx=${(l.fx / 1000).toFixed(2)} kN, Fy=${(l.fy / 1000).toFixed(2)} kN`);
      } else if (l.type === 'concentrated_moment') {
        lines.push(`  Стержень ${eName}: Сосредоточенный момент @ ${(l.position * 100).toFixed(0)}% | M=${(l.m / 1000).toFixed(2)} kN·m`);
      } else if (l.type === 'distributed') {
        lines.push(`  Стержень ${eName}: Распределённая нагрузка | qy=${(l.qyStart / 1000).toFixed(2)}..${(l.qyEnd / 1000).toFixed(2)} kN/m`);
      }
    }
    lines.push('');

    lines.push(`Степень статической неопределимости: ${result.degreeOfIndeterminacy}`);
    lines.push('');

    lines.push('2. РЕАКЦИИ ОПОР');
    lines.push(hr2);
    lines.push('');
    lines.push(`  ${'Узел'.padEnd(8)} ${'Rx (kN)'.padEnd(14)} ${'Ry (kN)'.padEnd(14)} ${'M (kN·m)'.padEnd(14)}`);
    for (const r of result.reactions) {
      const node = model.nodes.find(n => n.id === r.nodeId);
      lines.push(`  ${(node?.label || r.nodeId).padEnd(8)} ${(r.Rx / 1000).toFixed(4).padEnd(14)} ${(r.Ry / 1000).toFixed(4).padEnd(14)} ${(r.Rm / 1000).toFixed(4).padEnd(14)}`);
    }
    lines.push('');

    // Equilibrium check
    let sumFx = 0, sumFy = 0;
    for (const r of result.reactions) {
      sumFx += r.Rx;
      sumFy += r.Ry;
    }
    for (const l of model.loads) {
      if (l.type === 'concentrated_force') {
        sumFx += l.fx;
        sumFy += l.fy;
      } else if (l.type === 'distributed') {
        const elem = model.elements.find(e => e.id === l.elementId);
        if (elem) {
          const n1 = model.nodes.find(n => n.id === elem.startNodeId);
          const n2 = model.nodes.find(n => n.id === elem.endNodeId);
          if (n1 && n2) {
            const dx = n2.x - n1.x;
            const dy = n2.y - n1.y;
            const L = Math.sqrt(dx * dx + dy * dy);
            const cos = dx / L;
            const sin = dy / L;
            const avgQx = (l.qxStart + l.qxEnd) / 2;
            const avgQy = (l.qyStart + l.qyEnd) / 2;
            // Local to global
            sumFx += (avgQx * cos - avgQy * sin) * L;
            sumFy += (avgQx * sin + avgQy * cos) * L;
          }
        }
      }
    }
    lines.push(`  Проверка равновесия: ΣFx = ${(sumFx / 1000).toFixed(6)} kN, ΣFy = ${(sumFy / 1000).toFixed(6)} kN`);
    lines.push('');

    lines.push('3. ПЕРЕМЕЩЕНИЯ УЗЛОВ');
    lines.push(hr2);
    lines.push('');
    lines.push(`  ${'Узел'.padEnd(8)} ${'δx (мм)'.padEnd(16)} ${'δy (мм)'.padEnd(16)} ${'φ (мрад)'.padEnd(16)}`);
    for (const d of result.displacements) {
      const node = model.nodes.find(n => n.id === d.nodeId);
      lines.push(`  ${(node?.label || d.nodeId).padEnd(8)} ${(d.dx * 1000).toFixed(6).padEnd(16)} ${(d.dy * 1000).toFixed(6).padEnd(16)} ${(d.phi * 1000).toFixed(6).padEnd(16)}`);
    }
    lines.push('');

    lines.push('4. ВНУТРЕННИЕ УСИЛИЯ');
    lines.push(hr2);
    lines.push('');

    for (const er of result.elementResults) {
      const elem = model.elements.find(e => e.id === er.elementId);
      lines.push(`  Стержень ${elem?.label || er.elementId}:`);
      lines.push(`  ${'x (м)'.padEnd(10)} ${'M (kN·m)'.padEnd(14)} ${'Q (kN)'.padEnd(14)} ${'N (kN)'.padEnd(14)}`);
      for (let i = 0; i < er.stations.length; i++) {
        if (i % 5 === 0 || i === er.stations.length - 1) {
          lines.push(`  ${er.stations[i].toFixed(3).padEnd(10)} ${(er.M[i] / 1000).toFixed(4).padEnd(14)} ${(er.Q[i] / 1000).toFixed(4).padEnd(14)} ${(er.N[i] / 1000).toFixed(4).padEnd(14)}`);
        }
      }
      lines.push('');
    }

    lines.push(hr);
    lines.push('  Расчёт выполнен в FrameSolver — Метод перемещений');
    lines.push(hr);

    const text = lines.join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'report.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Button
      variant="outline"
      size="sm"
      className="gap-1 text-xs"
      data-testid="button-export-report"
      disabled={!state.result?.success}
      onClick={handleExportReport}
    >
      <FileText className="w-3.5 h-3.5" />
      Отчёт
    </Button>
  );
}
