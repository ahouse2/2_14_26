import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';

type OnboardingStatus = 'active' | 'pending' | 'completed';
type ModuleState = 'locked' | 'ready' | 'in_progress' | 'completed';

interface OnboardingStep {
  id: string;
  label: string;
  detail: string;
}

interface TrainingModule {
  id: string;
  title: string;
  summary: string;
  objectives: string[];
  scenarios: string[];
  durationMinutes: number;
  difficulty: 'Foundational' | 'Intermediate' | 'Advanced';
  progress: number;
  state: ModuleState;
  icon: string;
}

const onboardingSteps: OnboardingStep[] = [
  {
    id: 'mission-profile',
    label: 'Mission Profile',
    detail: 'Set case posture, jurisdiction, and hearing tempo.',
  },
  {
    id: 'evidence-loadout',
    label: 'Evidence Loadout',
    detail: 'Map exhibits to witness lanes and risk vectors.',
  },
  {
    id: 'argument-lanes',
    label: 'Argument Lanes',
    detail: 'Assign opening, impeachment, and rebuttal playbooks.',
  },
  {
    id: 'simulation-check',
    label: 'Simulation Check',
    detail: 'Run confidence rehearsal and gap remediation pass.',
  },
];

const modules: TrainingModule[] = [
  {
    id: 'trial-ops-bootcamp',
    title: 'Trial Ops Bootcamp',
    summary: 'Rapid prep for calendaring pressure, evidentiary pivots, and live objections.',
    objectives: ['Build a courtroom-ready deck in under 20 minutes', 'Resolve evidentiary conflicts with citation support', 'Coordinate centcom and timeline modes'],
    scenarios: ['Emergency motion hearing', 'Witness contradiction drill', 'Exhibit admission challenge'],
    durationMinutes: 42,
    difficulty: 'Foundational',
    progress: 100,
    state: 'completed',
    icon: 'fa-solid fa-bolt',
  },
  {
    id: 'cross-exam-lab',
    title: 'Cross Examination Lab',
    summary: 'Practice contradiction detection, witness pressure arcs, and adaptive follow-up.',
    objectives: ['Surface contradiction clusters from graph context', 'Generate impeachment sequence with confidence levels', 'Track sentiment shifts during rehearsal'],
    scenarios: ['Hostile witness lane', 'Memory reliability attack', 'Timeline discrepancy trap'],
    durationMinutes: 55,
    difficulty: 'Intermediate',
    progress: 64,
    state: 'in_progress',
    icon: 'fa-solid fa-user-shield',
  },
  {
    id: 'strategy-refinement',
    title: 'Strategy Refinement Studio',
    summary: 'Tune legal theory, remedy posture, and rebuttal sequencing from new filings.',
    objectives: ['Derive argument deltas from newly ingested filings', 'Map favorable and adverse authority lanes', 'Publish a courtroom brief with citations'],
    scenarios: ['Late adverse authority', 'Sanctions risk escalation', 'Settlement leverage analysis'],
    durationMinutes: 50,
    difficulty: 'Advanced',
    progress: 0,
    state: 'ready',
    icon: 'fa-solid fa-chess-knight',
  },
  {
    id: 'jury-theater',
    title: 'Jury Theater',
    summary: 'Simulate narrative clarity and evidentiary pacing for juror comprehension.',
    objectives: ['Storyboard case facts into digestible beats', 'Stress-test visual exhibit cadence', 'Practice redirect after adverse reactions'],
    scenarios: ['Complex timeline compression', 'Technical witness translation', 'Damages narrative alignment'],
    durationMinutes: 48,
    difficulty: 'Advanced',
    progress: 0,
    state: 'locked',
    icon: 'fa-solid fa-users-viewfinder',
  },
];

const stepStatus = (stepIndex: number, currentStep: number): OnboardingStatus => {
  if (stepIndex < currentStep) {
    return 'completed';
  }
  if (stepIndex === currentStep) {
    return 'active';
  }
  return 'pending';
};

const moduleActionLabel = (state: ModuleState): string => {
  if (state === 'completed') return 'Review';
  if (state === 'in_progress') return 'Continue';
  if (state === 'ready') return 'Start';
  return 'Locked';
};

export function TrialUniversityPanel() {
  const navigate = useNavigate();
  const [selectedModuleId, setSelectedModuleId] = useState(modules[1]?.id ?? modules[0].id);
  const [onboardingEnabled, setOnboardingEnabled] = useState(true);
  const [currentStep, setCurrentStep] = useState(1);

  const selectedModule = useMemo(
    () => modules.find((moduleItem) => moduleItem.id === selectedModuleId) ?? modules[0],
    [selectedModuleId],
  );

  const completedSteps = currentStep;

  const handleAdvanceStep = (): void => {
    setCurrentStep((prev) => Math.min(prev + 1, onboardingSteps.length));
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="trial-u-shell panel-shell"
    >
      <header className="trial-u-header">
        <div>
          <p className="trial-u-kicker">Litigation Module</p>
          <h2>Trial University</h2>
          <p className="panel-subtitle">Interactive onboarding and drill tracks for courtroom readiness.</p>
        </div>
        <div className="trial-u-status-row" role="status" aria-live="polite">
          <span>{completedSteps}/{onboardingSteps.length} onboarding checkpoints</span>
          <span>{Math.round((completedSteps / onboardingSteps.length) * 100)}% aligned</span>
        </div>
      </header>

      <section className="trial-u-onboarding" aria-label="Interactive onboarding">
        <header>
          <h3>Interactive Onboarding</h3>
          <button
            type="button"
            className="ghost"
            onClick={() => setOnboardingEnabled((value) => !value)}
            aria-pressed={onboardingEnabled}
          >
            {onboardingEnabled ? 'Pause Guide' : 'Resume Guide'}
          </button>
        </header>

        <ol className="trial-u-stepper">
          {onboardingSteps.map((step, index) => {
            const status = stepStatus(index, currentStep);
            return (
              <li key={step.id} className={`trial-u-step trial-u-step--${status}`}>
                <div className="trial-u-step__badge" aria-hidden="true">
                  {status === 'completed' ? '✓' : index + 1}
                </div>
                <div>
                  <p className="trial-u-step__label">{step.label}</p>
                  <p className="trial-u-step__detail">{step.detail}</p>
                </div>
              </li>
            );
          })}
        </ol>

        {onboardingEnabled && currentStep < onboardingSteps.length ? (
          <div className="trial-u-guide-card">
            <p className="trial-u-guide-card__title">Current checkpoint: {onboardingSteps[currentStep].label}</p>
            <p>{onboardingSteps[currentStep].detail}</p>
            <div className="trial-u-guide-card__actions">
              <button type="button" onClick={handleAdvanceStep}>Mark Complete</button>
            </div>
          </div>
        ) : (
          <div className="trial-u-guide-card trial-u-guide-card--complete">
            <p className="trial-u-guide-card__title">Onboarding Complete</p>
            <p>Core setup is aligned. Continue with module drills to harden trial execution.</p>
          </div>
        )}
      </section>

      <section className="trial-u-content-grid" aria-label="Module library and lesson details">
        <div className="trial-u-modules">
          <h3>Module Tracks</h3>
          <div className="trial-u-module-list">
            {modules.map((moduleItem) => (
              <button
                type="button"
                key={moduleItem.id}
                className={`trial-u-module-card ${selectedModuleId === moduleItem.id ? 'is-selected' : ''} ${moduleItem.state === 'locked' ? 'is-locked' : ''}`}
                onClick={() => setSelectedModuleId(moduleItem.id)}
                disabled={moduleItem.state === 'locked'}
                aria-pressed={selectedModuleId === moduleItem.id}
              >
                <div className="trial-u-module-card__head">
                  <span className="trial-u-module-card__icon"><i className={moduleItem.icon} /></span>
                  <span className="trial-u-module-card__tag">{moduleItem.difficulty}</span>
                </div>
                <h4>{moduleItem.title}</h4>
                <p>{moduleItem.summary}</p>
                <div className="trial-u-module-card__meta">
                  <span>{moduleItem.durationMinutes} min</span>
                  <span>{moduleActionLabel(moduleItem.state)}</span>
                </div>
                <div className="trial-u-progress" aria-hidden="true">
                  <span style={{ width: `${moduleItem.progress}%` }} />
                </div>
              </button>
            ))}
          </div>
        </div>

        <article className="trial-u-detail">
          <header>
            <p className="trial-u-kicker">Selected Module</p>
            <h3>{selectedModule.title}</h3>
            <p>{selectedModule.summary}</p>
          </header>
          <div className="trial-u-detail-grid">
            <section>
              <h4>Learning Objectives</h4>
              <ul>
                {selectedModule.objectives.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
            <section>
              <h4>Practice Scenarios</h4>
              <ul>
                {selectedModule.scenarios.map((scenario) => (
                  <li key={scenario}>{scenario}</li>
                ))}
              </ul>
            </section>
          </div>
          <footer className="trial-u-detail-actions">
            <button
              type="button"
              disabled={selectedModule.state === 'locked'}
              onClick={() => navigate('/mock-trial')}
            >
              {moduleActionLabel(selectedModule.state)} Module
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => navigate('/centcom')}
            >
              Open in Centcom
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => navigate('/forensics/default/my_documents/exampleDoc')}
            >
              Open Forensics Station
            </button>
          </footer>
        </article>
      </section>
    </motion.section>
  );
}
