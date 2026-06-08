/**
 * Tagged logging — matches nuxt-studio's use of `consola.withTag('Nuxt Studio')`.
 * Centralized so the whole studio layer logs consistently (and can be swapped).
 */
import { consola } from "consola";

export { consola };
export const logger = consola.withTag("Fumadocs Studio");
