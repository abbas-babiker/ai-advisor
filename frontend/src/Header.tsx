// The header of the app: its name, and for an open run the way back and the stage navigation.
import Icon, { Logo } from './Icon.tsx'
import type { Stage } from './Research.tsx'

type Props = {
  // False on the home view: the header then shows the name of the app only.
  inRun: boolean
  running: boolean
  stage: Stage
  hasUseCases: boolean
  onHome: () => void
  onStage: (stage: Stage) => void
}

export default function Header({ inRun, running, stage, hasUseCases, onHome, onStage }: Props) {
  return (
    <header className="top">
      <span className="brand"><Logo />AI Use Case Advisor</span>
      {inRun && (
        <>
          {/* A run that is streaming belongs to this view, so the way back opens when it ends. */}
          <button type="button" className="back" disabled={running} onClick={onHome}>
            <Icon name="back" />All discoveries
          </button>
          <nav className="stages" aria-label="Run stages">
            <button type="button" aria-current={stage === 'research' ? 'step' : undefined} onClick={() => onStage('research')}>
              {hasUseCases ? <Icon name="check" /> : <span>1</span>}Research
            </button>
            <button type="button" aria-current={stage === 'use_cases' ? 'step' : undefined} disabled={!hasUseCases} onClick={() => onStage('use_cases')}>
              <span>2</span>Use cases
            </button>
          </nav>
        </>
      )}
    </header>
  )
}
