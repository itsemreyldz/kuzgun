export interface HealthProcess {
  pid: number;
  kind: 'shell' | 'browser' | 'renderer' | 'gpu' | 'utility' | 'model';
  /** Bytes. */
  memory: number;
  /** Percent of all processor cores. */
  cpu: number;
  /** Tabs whose page this process draws. */
  tabs: string[];
}

export interface Health {
  processes: HealthProcess[];
  /** Background work running now. */
  agents: string[];
}

export interface Fault {
  place: string;
  kind: string;
  message: string;
}
