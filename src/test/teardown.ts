// Jest global teardown to clean up background resources
import { metricsCollector } from '../monitoring/MetricsCollector';

export default async function globalTeardown() {
  // Stop background interval in metrics collector to avoid open handle warnings
  metricsCollector.stop();
}
