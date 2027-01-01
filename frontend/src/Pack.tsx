// The discovery pack stage of a run: what the consultant takes into the meeting. One block per use case.
import type { DiscoveryPack, UseCase } from './api.ts'
import { pageTitle } from './steps.ts'
import type { Step } from './steps.ts'

type Props = {
  pack: DiscoveryPack
  // The proposed use cases: the pack names a use case by its id, the view shows its title.
  useCases: UseCase[]
  // The timeline rows of the run: they hold the title of every page the research found.
  steps: Step[]
}

export default function Pack({ pack, useCases, steps }: Props) {
  const titleOf = (id: string) => useCases.find((useCase) => useCase.id === id)?.title ?? id
  const minutes = pack.agenda.reduce((total, item) => total + item.minutes, 0)
  const plan = pack.proof_of_value_plan

  return (
    <main className="page pack">
      <div className="use-cases-head">
        <h2>Discovery pack</h2>
        <span className="meta">Built from the use cases you kept and your notes. It covers the first three you kept.</span>
      </div>
      <section className="panel">
        <div className="panel-head">
          <h2>Agenda</h2>
          <span className="meta">{minutes} minutes</span>
        </div>
        <ol className="agenda">
          {pack.agenda.map((item, index) => (
            <li key={index}>
              <span className="minutes">{item.minutes} min</span>
              {/* dir="auto" lets Arabic text read from right to left. */}
              <div dir="auto">
                <strong>{item.topic}</strong>
                <span>{item.goal}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>
      {pack.use_cases.map((block) => (
        <section key={block.use_case_id} className="panel">
          <div className="panel-head">
            <h2 dir="auto">{titleOf(block.use_case_id)}</h2>
          </div>
          <div className="pack-group">
            <span className="label">Hypothesis</span>
            <p dir="auto">{block.hypothesis}</p>
            {block.source
              ? <a href={block.source} target="_blank" rel="noreferrer">{pageTitle(steps, block.source)}</a>
              : <span className="meta">No source found in the research</span>}
          </div>
          <div className="pack-group">
            <span className="label">Questions</span>
            <ul className="questions">
              {block.questions.map((one, index) => (
                <li key={index}>
                  <span className="chip">{one.stakeholder}</span>
                  <span dir="auto">{one.question}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="pack-group">
            <span className="label">Data to ask for</span>
            <ul dir="auto">{block.data_items.map((item, index) => <li key={index}>{item}</li>)}</ul>
          </div>
          {/* Baseline and target are left open on purpose: the consultant fills them in with the customer. */}
          <div className="table-scroll">
            <table className="metrics">
              <thead>
                <tr><th>Metric</th><th>Baseline</th><th>Target</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td dir="auto">{block.metric}</td>
                  <td className="open">[confirm in meeting]</td>
                  <td className="open">[agree with sponsor]</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {pack.parked_ids.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2>Parked</h2>
            <span className="meta">You kept these too. They are not covered in this session</span>
          </div>
          <ul dir="auto">{pack.parked_ids.map((id) => <li key={id}>{titleOf(id)}</li>)}</ul>
        </section>
      )}
      <section className="panel">
        <div className="panel-head">
          <h2>Proof of value plan</h2>
          <span className="meta">Suggested first proof</span>
        </div>
        <div className="pack-group" dir="auto">
          <h3>{titleOf(plan.use_case_id)}</h3>
          <p>{plan.reason}</p>
        </div>
        <div className="pack-group" dir="auto">
          <span className="label">Scope</span>
          <p>{plan.scope}</p>
        </div>
        <div className="pack-group" dir="auto">
          <span className="label">Duration</span>
          <p>{plan.duration}</p>
        </div>
        <div className="pack-group">
          <span className="label">Risks</span>
          <ul dir="auto">{plan.risks.map((risk, index) => <li key={index}>{risk}</li>)}</ul>
        </div>
      </section>
    </main>
  )
}
