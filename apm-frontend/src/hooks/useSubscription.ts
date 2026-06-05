import { useStore } from '../store/useStore';

/**
 * Hook to check feature availability based on active subscription.
 * In "My Agents" context — user's own subscription.
 * In project context — project creator's subscription (all members get creator's plan features).
 */
export function useSubscription() {
  const subscription = useStore((s) => s.subscription);
  const features = subscription?.features;

  return {
    plan: subscription?.plan || 'Free',
    maxAgents: subscription?.maxAgents || 1,
    retentionDays: subscription?.retentionDays || 7,
    currentAgentCount: subscription?.currentAgentCount || 0,

    // Feature flags
    hasProcessKill: features?.processKill ?? false,
    hasServiceManagement: features?.serviceManagement ?? false,
    hasEventLog: features?.eventLog ?? false,
    hasScheduledTasks: features?.scheduledTasks ?? false,
    hasFileManager: features?.fileManagerRead ?? false,
    hasFileManagerWrite: features?.fileManagerWrite ?? false,
    hasRemoteShell: features?.remoteShell ?? false,
    hasRemoteDesktop: features?.remoteDesktop ?? false,

    // Full objects
    features,
    subscription,
    isLoaded: subscription !== null,
  };
}

/**
 * Returns the minimum plan required for a feature.
 */
export function getRequiredPlan(feature: string): string {
  const proFeatures = new Set([
    'processKill', 'serviceManagement', 'eventLog', 'scheduledTasks',
    'fileManagerRead', 'remoteShell', 'webhookAlerts',
  ]);
  const businessFeatures = new Set([
    'fileManagerWrite', 'remoteDesktop', 'emailAlerts',
    'telegramAlerts', 'discordAlerts', 'batchOps', 'auditLog',
  ]);

  if (proFeatures.has(feature)) return 'Pro';
  if (businessFeatures.has(feature)) return 'Business';
  return 'Business';
}
