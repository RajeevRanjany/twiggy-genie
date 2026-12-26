import type { Repositories, Store } from "@/domain/ports";
import type { Database } from "./client";
import type { Executor } from "./executor";
import { createCartRepository } from "./repositories/cart-repository";
import { createCatalogRepository } from "./repositories/catalog-repository";
import { createConfirmationRepository } from "./repositories/confirmation-repository";
import { createOrderRepository } from "./repositories/order-repository";
import { createProfileRepository } from "./repositories/profile-repository";

export function createRepositories(db: Executor): Repositories {
  return {
    catalog: createCatalogRepository(db),
    profiles: createProfileRepository(db),
    carts: createCartRepository(db),
    confirmations: createConfirmationRepository(db),
    orders: createOrderRepository(db),
  };
}

export function createStore(db: Database): Store {
  return {
    repos: createRepositories(db),
    transaction: (work) => db.transaction((tx) => work(createRepositories(tx))),
  };
}
