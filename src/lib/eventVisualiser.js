import { escapeHtml } from './ui.js';

/**
 * Interactive Event Flow visualiser (Stage -> Screen -> Seat -> Button)
 * showing Capture (phase 1), Target (phase 2), and Bubble (phase 3) with ripple highlights.
 */
export function renderEventFlowVisualiser(hostEl, { trace = [], activeIndex = -1 } = {}) {
  if (!hostEl) return;

  const boxStyle = (id, phaseMatch) => {
    const active = trace[activeIndex]?.node === id;
    const border = active ? 'var(--gold-500)' : 'var(--ink-600)';
    const bg = active
      ? (phaseMatch === 1 ? 'rgba(53,194,181,0.16)' : phaseMatch === 3 ? 'rgba(230,180,80,0.18)' : 'rgba(63,207,142,0.18)')
      : 'var(--ink-900)';
    return `border:2px solid ${border};border-radius:10px;padding:0.75rem;background:${bg};transition:background-color 200ms, border-color 200ms;`;
  };

  const activeStep = trace[activeIndex] || null;
  const activePhase = activeStep?.phase || 0;

  hostEl.innerHTML = `
    <div style="${boxStyle('stage', activePhase)}">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.45rem;">
        <strong class="mono" style="font-size:0.86rem;">#stage (Outer Container)</strong>
        ${activeStep?.node === 'stage' ? `<span class="badge-chip gold">${escapeHtml(activeStep.label)}</span>` : ''}
      </div>
      <div style="${boxStyle('screen', activePhase)}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.45rem;">
          <strong class="mono" style="font-size:0.86rem;">#screen</strong>
          ${activeStep?.node === 'screen' ? `<span class="badge-chip gold">${escapeHtml(activeStep.label)}</span>` : ''}
        </div>
        <div style="${boxStyle('seat', activePhase)}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.45rem;">
            <strong class="mono" style="font-size:0.86rem;">#seat</strong>
            ${activeStep?.node === 'seat' ? `<span class="badge-chip gold">${escapeHtml(activeStep.label)}</span>` : ''}
          </div>
          <div style="text-align:center;padding:0.4rem;">
            <span class="btn btn-primary" style="pointer-events:none;${activeStep?.node === 'btn' ? 'box-shadow:0 0 0 3px var(--gold-500);' : ''}">#btn (Target)</span>
          </div>
        </div>
      </div>
    </div>
    ${trace.length > 0 ? `
      <div style="margin-top:0.75rem;display:flex;flex-wrap:wrap;gap:0.4rem;">
        ${trace.map((t, i) => `<span class="badge-chip ${i === activeIndex ? 'gold' : ''}">${i + 1}. ${escapeHtml(t.log)} (phase ${t.phase})</span>`).join('')}
      </div>
    ` : ''}
  `;
}
