import { getDatabase } from "@/db/client";
import { createStore } from "@/db/store";
import type { ServiceContext, Store } from "@/domain/ports";
import type { SessionConstraints } from "@/domain/safety/constraints";
import { getEnv } from "./env";

let store: Store | undefined;

export function getStore(): Store {
  store ??= createStore(getDatabase());
  return store;
}

export function serviceContext(userId: string, constraints?: SessionConstraints): ServiceContext {
  const env = getEnv();
  return {
    userId,
    now: new Date(),
    settings: { enforceOpenHours: env.ENFORCE_OPEN_HOURS, simSpeed: env.SIM_SPEED },
    constraints,
  };
}
