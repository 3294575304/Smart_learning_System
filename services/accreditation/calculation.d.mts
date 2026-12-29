export function equalGoalWeights(goals: readonly {id:string}[]): {id:string;weight:number}[];
export interface Report {
  ready: boolean;
  minimum: number | null;
  issues: number;
  requirements: {
    id: number;
    name: string;
    value: number | null;
    minimum: string[];
    points: string[];
  }[];
  points: {
    id: string;
    description: string;
    sum: number;
    value: number | null;
    issues: string[];
    details: {
      course: string;
      weight: number;
      value: number | null;
      errors: string[];
    }[];
  }[];
}
export function createPlan(
  seed: typeof import("./seed.json"),
): import("./schemas").State;
export function evaluate(plan: unknown, cycleId: string): Report;
export function validatePlan(plan: unknown): void;
