import type { Task } from "@motorprint/core";

export type Hand = "left" | "right";
export type HandChoice = "both" | Hand;
export type Step = { kind: "hand"; task: Task; hand: Hand; key: string } | { kind: "voice"; key: "voice" };

/** Order follows the MDS-UPDRS motor items (3.4 to 3.6, then tremor 3.15/3.17), without scoring them. */
export const HAND_TASKS: readonly Task[] = ["tap", "openclose", "pronation", "tremor_rest", "tremor_postural"];
export const TASK_SECONDS = 10;
export const VOICE_SECONDS = 8;

export function isCycleTask(t: Task): boolean {
  return t === "tap" || t === "openclose" || t === "pronation";
}

export function buildSteps(choice: HandChoice): Step[] {
  const hands: Hand[] = choice === "both" ? ["right", "left"] : [choice];
  const steps: Step[] = hands.flatMap((hand) => HAND_TASKS.map((task) => ({ kind: "hand" as const, task, hand, key: `${task}-${hand}` })));
  steps.push({ kind: "voice", key: "voice" });
  return steps;
}
