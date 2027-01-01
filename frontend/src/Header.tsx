// The header of the app: its name, and for an open run the way back and the stage navigation.
import Icon, { Logo } from './Icon.tsx'
import type { Run, Stage } from './Research.tsx'

// The home view passes nothing: the header then shows the name of the app only.
type Props = {
  run?: Run
  stage?: Stage
  onHome?: () => void
  onStage?: (stage: Stage) => void
}

export default function Header({ run, stage, onHome, onStage }: Props) {
  const reviewed = run?.pack != null
  return (
    <header className="top">
      <span className="brand"><Logo />AI Use Case Advisor</span>
      {run && (
        <>
          {/* A run that is streaming belongs to this view, so the way back opens when it ends. */}
          <button type="button" className="back" disabled={run.status === 'running'} onClick={onHome}>
            <Icon name="back" />All discoveries
          </button>
          <nav className="stages" aria-label="Run stages">
            <button type="button" aria-current={stage === 'research' ? 'step' : undefined} onClick={() => onStage?.('research')}>
              {run.useCases.length ? <Icon name="check" /> : <span>1</span>}Research
            </button>
            {/* Amber while the run is paused for the review. */}
            <button type="button" className={run.status === 'waiting' ? 'waiting' : ''} aria-current={stage === 'review' ? 'step' : undefined} disabled={!run.useCases.length} onClick={() => onStage?.('review')}>
              {reviewed ? <Icon name="check" /> : <span>2</span>}Your review
            </button>
            <button type="button" aria-current={stage === 'pack' ? 'step' : undefined} disabled={!reviewed} onClick={() => onStage?.('pack')}>
              <span>3</span>Discovery pack
            </button>
          </nav>
        </>
      )}
    </header>
  )
}
