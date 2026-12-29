import { createDecisionModelEnvironmentAtoms } from "@t3tools/client-runtime/state/decision-model";

import { connectionAtomRuntime } from "../connection/runtime";

export const decisionModelEnvironment = createDecisionModelEnvironmentAtoms(connectionAtomRuntime);
