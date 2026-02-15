import axios from 'axios';

const BASE = (() => {
  if (typeof __API_BASE__ !== 'undefined' && __API_BASE__) {
    return __API_BASE__ as string;
  }
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return '';
})();

function withBase(path: string): string {
  return `${BASE}${path}`;
}

const API_BASE_URL = '/workflow';

export interface WorkflowRunResponse {
  runs: Array<{ run_id: string; phase: string; payload: Record<string, unknown> }>;
}

export interface WorkflowRunState {
  run_id: string;
  case_id: string;
  requested_phases: string[];
  status: string;
  control: Record<string, boolean>;
  current_phase?: string | null;
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
  phases: Array<{
    phase: string;
    status: string;
    run_id?: string | null;
    artifacts: Array<{ artifact_id: string; format: string; path: string }>; 
    summary: Record<string, unknown>;
    started_at?: string | null;
    completed_at?: string | null;
    error?: string | null;
  }>;
}

export interface WorkflowRunEventsResponse {
  events: Array<{ event: string; timestamp: string; payload: Record<string, unknown> }>; 
  cursor: number;
}

export interface WorkflowPolicy {
  autonomy_mode: 'low' | 'balanced' | 'high';
  priority_mode: 'precision' | 'balanced' | 'speed';
  manual_phase_gate: boolean;
  trust_threshold: number;
  exploration_probability: number;
  default_phases: string[];
  updated_at: string;
}

export interface WorkflowSchedule {
  schedule_id: string;
  name: string;
  case_id: string;
  phases: string[];
  interval_minutes: number;
  enabled: boolean;
  manual_phase_gate: boolean;
  next_run_at?: string | null;
  last_run_at?: string | null;
  last_run_id?: string | null;
  created_at: string;
  updated_at: string;
}

export const runWorkflow = async (caseId: string, phases: string[]): Promise<WorkflowRunResponse> => {
  const response = await axios.post<WorkflowRunResponse>(withBase(`${API_BASE_URL}/run`), {
    case_id: caseId,
    phases,
    auto_run: true,
  });
  return response.data;
};

export const runPhase = async (caseId: string, phases: string[]): Promise<WorkflowRunResponse> => {
  const response = await axios.post<WorkflowRunResponse>(withBase(`${API_BASE_URL}/phase`), {
    case_id: caseId,
    phases,
  });
  return response.data;
};

export const createWorkflowRun = async (caseId: string, phases: string[]): Promise<WorkflowRunState> => {
  const response = await axios.post<WorkflowRunState>(withBase(`${API_BASE_URL}/runs`), {
    case_id: caseId,
    phases,
  });
  return response.data;
};

export const getWorkflowRun = async (caseId: string, runId: string): Promise<WorkflowRunState> => {
  const response = await axios.get<WorkflowRunState>(withBase(`${API_BASE_URL}/runs/${runId}`), {
    params: { case_id: caseId },
  });
  return response.data;
};

export const getWorkflowEvents = async (caseId: string, runId: string, since: number): Promise<WorkflowRunEventsResponse> => {
  const response = await axios.get<WorkflowRunEventsResponse>(withBase(`${API_BASE_URL}/runs/${runId}/events`), {
    params: { case_id: caseId, since },
  });
  return response.data;
};

export const pauseWorkflowRun = async (caseId: string, runId: string): Promise<WorkflowRunState> => {
  const response = await axios.post<WorkflowRunState>(withBase(`${API_BASE_URL}/runs/${runId}/pause`), null, {
    params: { case_id: caseId },
  });
  return response.data;
};

export const resumeWorkflowRun = async (caseId: string, runId: string): Promise<WorkflowRunState> => {
  const response = await axios.post<WorkflowRunState>(withBase(`${API_BASE_URL}/runs/${runId}/resume`), null, {
    params: { case_id: caseId },
  });
  return response.data;
};

export const stopWorkflowRun = async (caseId: string, runId: string): Promise<WorkflowRunState> => {
  const response = await axios.post<WorkflowRunState>(withBase(`${API_BASE_URL}/runs/${runId}/stop`), null, {
    params: { case_id: caseId },
  });
  return response.data;
};

export const retryWorkflowPhase = async (
  caseId: string,
  runId: string,
  phase?: string
): Promise<WorkflowRunState> => {
  const response = await axios.post<WorkflowRunState>(withBase(`${API_BASE_URL}/runs/${runId}/retry`), {
    phase,
  }, {
    params: { case_id: caseId },
  });
  return response.data;
};

export const getWorkflowPolicy = async (): Promise<WorkflowPolicy> => {
  const response = await axios.get<WorkflowPolicy>(withBase(`${API_BASE_URL}/policy`));
  return response.data;
};

export const updateWorkflowPolicy = async (patch: Partial<WorkflowPolicy>): Promise<WorkflowPolicy> => {
  const response = await axios.put<WorkflowPolicy>(withBase(`${API_BASE_URL}/policy`), patch);
  return response.data;
};

export const listWorkflowSchedules = async (caseId?: string): Promise<WorkflowSchedule[]> => {
  const response = await axios.get<WorkflowSchedule[]>(withBase(`${API_BASE_URL}/schedules`), {
    params: caseId ? { case_id: caseId } : undefined,
  });
  return response.data;
};

export const createWorkflowSchedule = async (payload: {
  name: string;
  case_id: string;
  phases: string[];
  interval_minutes: number;
  enabled?: boolean;
  manual_phase_gate?: boolean;
}): Promise<WorkflowSchedule> => {
  const response = await axios.post<WorkflowSchedule>(withBase(`${API_BASE_URL}/schedules`), payload);
  return response.data;
};

export const updateWorkflowSchedule = async (
  scheduleId: string,
  patch: Partial<WorkflowSchedule> & { reset_timer?: boolean }
): Promise<WorkflowSchedule> => {
  const response = await axios.patch<WorkflowSchedule>(
    withBase(`${API_BASE_URL}/schedules/${encodeURIComponent(scheduleId)}`),
    patch
  );
  return response.data;
};

export const deleteWorkflowSchedule = async (scheduleId: string): Promise<void> => {
  await axios.delete(withBase(`${API_BASE_URL}/schedules/${encodeURIComponent(scheduleId)}`));
};

export const triggerWorkflowSchedule = async (scheduleId: string): Promise<WorkflowSchedule> => {
  const response = await axios.post<WorkflowSchedule>(
    withBase(`${API_BASE_URL}/schedules/${encodeURIComponent(scheduleId)}/trigger`)
  );
  return response.data;
};
