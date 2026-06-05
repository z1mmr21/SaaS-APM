import { Box, Typography, Stack, Button, Chip } from '@mui/material';
import { Lock as LockIcon, Star as StarIcon } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { getRequiredPlan } from '../hooks/useSubscription';

interface FeatureGateProps {
  feature: string;
  featureLabel: string;
  currentPlan: string;
}

/**
 * Full-page placeholder shown when a feature is not available in the current subscription.
 */
export default function FeatureGate({ feature, featureLabel, currentPlan }: FeatureGateProps) {
  const navigate = useNavigate();
  const requiredPlan = getRequiredPlan(feature);

  const planColors: Record<string, string> = {
    Free: '#6b7280',
    Pro: '#3b82f6',
    Business: '#8b5cf6',
  };

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '50vh',
        textAlign: 'center',
      }}
    >
      <Stack spacing={3} alignItems="center" sx={{ maxWidth: 420 }}>
        <Box
          sx={{
            width: 80,
            height: 80,
            borderRadius: '50%',
            background: 'rgba(139, 92, 246, 0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <LockIcon sx={{ fontSize: 40, color: '#8b5cf6' }} />
        </Box>

        <Typography variant="h5" fontWeight={700}>
          {featureLabel}
        </Typography>

        <Typography variant="body1" color="text.secondary">
          This feature requires a <strong>{requiredPlan}</strong> plan or higher.
        </Typography>

        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="body2" color="text.secondary">Current plan:</Typography>
          <Chip
            label={currentPlan}
            size="small"
            sx={{
              fontWeight: 600,
              backgroundColor: `${planColors[currentPlan] || '#6b7280'}22`,
              color: planColors[currentPlan] || '#6b7280',
            }}
          />
        </Stack>

        <Button
          variant="contained"
          startIcon={<StarIcon />}
          onClick={() => navigate('/settings')}
          sx={{
            borderRadius: 2,
            px: 4,
            py: 1.2,
            background: `linear-gradient(135deg, ${planColors[requiredPlan] || '#8b5cf6'} 0%, ${planColors[requiredPlan] || '#8b5cf6'}cc 100%)`,
            fontSize: '0.95rem',
          }}
        >
          Upgrade to {requiredPlan}
        </Button>
      </Stack>
    </Box>
  );
}
