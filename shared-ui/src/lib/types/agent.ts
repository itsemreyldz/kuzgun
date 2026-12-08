// Saved workflows and the night researcher's topics and reports.

export type StepKind = 'open' | 'read' | 'pick' | 'ask' | 'click' | 'fill' | 'note';

export interface Step {
  kind: StepKind;
  /** The address, selector, instruction, element name or note title. */
  value: string;
  /** What a `fill` step writes. */
  extra: string;
}

export interface Workflow {
  id: string;
  name: string;
  steps: Step[];
}

export interface Topic {
  id: string;
  name: string;
  question: string;
  sources: string[];
  enabled: boolean;
  last_run_ms: number;
}

export interface Report {
  id: string;
  topic_id: string;
  name: string;
  made_ms: number;
  text: string;
  sources: { title: string; url: string }[];
  unread: boolean;
}
