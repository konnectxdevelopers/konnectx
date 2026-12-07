import { Redirect } from 'expo-router';
import { ErrorState, LoadingState } from '../components/ui';
import { nextRouteForUser, useAuth } from '../auth/AuthProvider';
import OnboardingScreen from '../features/onboarding/OnboardingScreen';

export default function IndexRoute() {
  const { session, ready, restoreError, restoreSession } = useAuth();

  if (!ready) {
    return <LoadingState message="Restoring your account..." />;
  }

  if (restoreError) {
    return (
      <ErrorState
        title="Could not restore your login"
        description={restoreError.message}
        actionLabel="Retry"
        onRetry={restoreSession}
      />
    );
  }

  if (session?.user) {
    return <Redirect href={nextRouteForUser(session.user)} />;
  }

  return <OnboardingScreen />;
}
