import { useState, useEffect } from 'react';
import {
  Box,
  Paper,
  Typography,
  TextField,
  Button,
  Stack,
  Divider,
  Alert,
  CircularProgress,
  Avatar,
  IconButton,
  InputAdornment,
  Grid,
  Card,
  CardContent,
  Chip,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
} from '@mui/material';
import {
  Lock as LockIcon,
  Warning as WarningIcon,
  Visibility,
  VisibilityOff,
  Email as EmailIcon,
  CalendarMonth as CalendarIcon,
  Star as StarIcon,
  Check as CheckIcon,
  Close as CloseIcon,
} from '@mui/icons-material';
import { useStore } from '../store/useStore';
import { authApi, projectsApi } from '../services/api';
import type { SubscriptionDetails } from '../types';

const planColors: Record<string, string> = {
  Free: '#6b7280',
  Pro: '#3b82f6',
  Business: '#8b5cf6',
};

interface SubscriptionInfo {
  plan: string;
  maxAgents: number;
  retentionDays: number;
  currentAgentCount: number;
  startedAt: string;
  expiresAt?: string;
  features: Record<string, boolean>;
}

const planDetails = [
  {
    name: 'Free',
    price: '$0',
    priceLabel: 'forever',
    features: [
      { label: '1 Agent', included: true },
      { label: '7 days retention', included: true },
      { label: 'Basic monitoring', included: true },
      { label: 'Remote Shell', included: false },
      { label: 'Service Management', included: false },
      { label: 'File Manager', included: false },
      { label: 'Remote Desktop', included: false },
      { label: 'Alerts', included: false },
    ],
  },
  {
    name: 'Pro',
    price: '$29',
    priceLabel: '/month',
    features: [
      { label: '10 Agents', included: true },
      { label: '30 days retention', included: true },
      { label: 'Basic monitoring', included: true },
      { label: 'Remote Shell', included: true },
      { label: 'Service Management', included: true },
      { label: 'File Manager (Read)', included: true },
      { label: 'Event Log', included: true },
      { label: 'Scheduled Tasks', included: true },
      { label: 'Webhook Alerts', included: true },
      { label: 'Remote Desktop', included: false },
      { label: 'Email Alerts', included: false },
    ],
  },
  {
    name: 'Business',
    price: '$99',
    priceLabel: '/month',
    features: [
      { label: '50 Agents', included: true },
      { label: '90 days retention', included: true },
      { label: 'Everything in Pro', included: true },
      { label: 'Remote Desktop', included: true },
      { label: 'File Manager (R/W)', included: true },
      { label: 'Email Alerts', included: true },
      { label: 'Batch Operations', included: true },
      { label: 'Audit Log', included: true },
      { label: 'Telegram & Discord', included: true },
    ],
  },
];

export default function Settings() {
  const { user } = useStore();
  const setStoreSubscription = useStore((s) => s.setSubscription);
  const currentProject = useStore((s) => s.currentProject);

  const [profile, setProfile] = useState<{
    username: string;
    email: string;
    createdAt: string;
  } | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [subscription, setSubscription] = useState<SubscriptionInfo | null>(null);
  const [subLoading, setSubLoading] = useState(true);
  const [planChangeLoading, setPlanChangeLoading] = useState<string | null>(null);
  const [planChangeError, setPlanChangeError] = useState<string | null>(null);

  useEffect(() => {
    loadProfile();
    loadSubscription();
  }, []);

  const loadProfile = async () => {
    try {
      setProfileLoading(true);
      const response = await authApi.me();
      setProfile(response.data);
      setProfileError(null);
    } catch (err: any) {
      setProfileError(err.response?.data?.error || 'Failed to load profile');
      if (user) {
        setProfile({
          username: user.username,
          email: user.email,
          createdAt: user.createdAt,
        });
      }
    } finally {
      setProfileLoading(false);
    }
  };

  const loadSubscription = async () => {
    try {
      setSubLoading(true);
      const res = await authApi.getSubscription();
      setSubscription(res.data);
    } catch {
      // Will show default Free plan
    } finally {
      setSubLoading(false);
    }
  };

  const handleChangePlan = async (plan: string) => {
    try {
      setPlanChangeLoading(plan);
      setPlanChangeError(null);
      await authApi.changePlan(plan);
      await loadSubscription();
      // Always update global store subscription
      const res = await authApi.getSubscription();
      if (!currentProject) {
        // My Agents — use user's own subscription directly
        setStoreSubscription(res.data as SubscriptionDetails);
      } else {
        // In project context — refresh project subscription (reflects owner's changed plan)
        try {
          const projSub = await projectsApi.getSubscription(currentProject.id);
          setStoreSubscription(projSub.data);
        } catch { /* ignore */ }
      }
    } catch (err: any) {
      setPlanChangeError(err.response?.data?.error || 'Failed to change plan');
    } finally {
      setPlanChangeLoading(null);
    }
  };

  const handleChangePassword = async () => {
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Current password is required');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match');
      return;
    }

    try {
      setPasswordLoading(true);
      await authApi.changePassword(currentPassword, newPassword);
      setPasswordSuccess('Password changed successfully');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setPasswordError(err.response?.data?.error || 'Failed to change password');
    } finally {
      setPasswordLoading(false);
    }
  };

  const getInitials = (name: string) =>
    name.split(/[\s._-]+/).map((p) => p[0]).join('').toUpperCase().slice(0, 2);

  const InfoRow = ({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) => (
    <Stack
      direction="row"
      alignItems="center"
      spacing={1.5}
      sx={{ py: 1.25, px: 2, borderRadius: 1, bgcolor: 'action.hover' }}
    >
      <Box sx={{ color: 'text.secondary', display: 'flex' }}>{icon}</Box>
      <Typography variant="body2" color="text.secondary" sx={{ minWidth: 100 }}>
        {label}
      </Typography>
      <Typography variant="body2" fontWeight={500} sx={{ ml: 'auto !important' }}>
        {value}
      </Typography>
    </Stack>
  );

  const PasswordField = ({ label, value, onChange, show, onToggle, helperText, error }: {
    label: string; value: string; onChange: (v: string) => void;
    show: boolean; onToggle: () => void; helperText?: string; error?: boolean;
  }) => (
    <TextField
      label={label}
      type={show ? 'text' : 'password'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      fullWidth
      size="small"
      error={error}
      helperText={helperText}
      slotProps={{
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <IconButton size="small" onClick={onToggle} edge="end">
                {show ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  );

  const cardSx = { p: 3, border: '1px solid', borderColor: 'divider' };

  return (
    <Box sx={{ flexGrow: 1 }}>
      <Typography variant="h4" fontWeight={700} gutterBottom sx={{ fontSize: { xs: '1.5rem', sm: '2.125rem' } }}>
        Settings
      </Typography>
      <Typography variant="body2" color="text.secondary" mb={3}>
        Manage your account, subscription, and preferences
      </Typography>

      <Grid container spacing={3}>
        {/* Profile + Change Password */}
        <Grid size={{ xs: 12 }}>
          <Paper sx={cardSx}>
            {profileLoading ? (
              <Box display="flex" justifyContent="center" py={3}>
                <CircularProgress size={28} />
              </Box>
            ) : profileError && !profile ? (
              <Alert severity="error">{profileError}</Alert>
            ) : (
              <Grid container spacing={4}>
                {/* Profile section */}
                <Grid size={{ xs: 12, md: 5 }}>
                  <Typography variant="h6" fontWeight={600} mb={2}>Profile</Typography>
                  <Divider sx={{ mb: 3 }} />
                  <Stack spacing={3}>
                    <Stack direction="row" spacing={2.5} alignItems="center">
                      <Avatar sx={{ width: 56, height: 56, fontSize: '1.3rem', fontWeight: 700, bgcolor: 'primary.main' }}>
                        {getInitials(profile?.username || '?')}
                      </Avatar>
                      <Box>
                        <Typography variant="h6" fontWeight={600}>{profile?.username}</Typography>
                        {subscription && (
                          <Chip
                            label={subscription.plan}
                            size="small"
                            sx={{
                              mt: 0.5,
                              backgroundColor: `${planColors[subscription.plan] || '#6b7280'}22`,
                              color: planColors[subscription.plan] || '#6b7280',
                              fontWeight: 600,
                            }}
                          />
                        )}
                      </Box>
                    </Stack>
                    <Stack spacing={1}>
                      <InfoRow icon={<EmailIcon fontSize="small" />} label="Email" value={profile?.email || '-'} />
                      <InfoRow icon={<CalendarIcon fontSize="small" />} label="Member since" value={profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString() : '-'} />
                      {subscription && (
                        <InfoRow
                          icon={<StarIcon fontSize="small" />}
                          label="Agents"
                          value={`${subscription.currentAgentCount} / ${subscription.maxAgents}`}
                        />
                      )}
                    </Stack>
                  </Stack>
                </Grid>

                {/* Divider */}
                <Grid size={{ xs: 12, md: 'auto' }} sx={{ display: { xs: 'none', md: 'flex' }, justifyContent: 'center' }}>
                  <Divider orientation="vertical" flexItem />
                </Grid>
                <Grid size={{ xs: 12 }} sx={{ display: { xs: 'block', md: 'none' } }}>
                  <Divider />
                </Grid>

                {/* Change Password section */}
                <Grid size={{ xs: 12, md: 'grow' }}>
                  <Stack direction="row" spacing={1} alignItems="center" mb={2}>
                    <LockIcon color="primary" fontSize="small" />
                    <Typography variant="h6" fontWeight={600}>Change Password</Typography>
                  </Stack>
                  <Divider sx={{ mb: 3 }} />

                  {passwordError && (
                    <Alert severity="error" sx={{ mb: 2 }} onClose={() => setPasswordError(null)}>{passwordError}</Alert>
                  )}
                  {passwordSuccess && (
                    <Alert severity="success" sx={{ mb: 2 }} onClose={() => setPasswordSuccess(null)}>{passwordSuccess}</Alert>
                  )}

                  <Stack spacing={2.5}>
                    <PasswordField
                      label="Current Password"
                      value={currentPassword}
                      onChange={setCurrentPassword}
                      show={showCurrentPassword}
                      onToggle={() => setShowCurrentPassword(!showCurrentPassword)}
                    />
                    <PasswordField
                      label="New Password"
                      value={newPassword}
                      onChange={setNewPassword}
                      show={showNewPassword}
                      onToggle={() => setShowNewPassword(!showNewPassword)}
                      helperText="Minimum 6 characters"
                    />
                    <PasswordField
                      label="Confirm New Password"
                      value={confirmPassword}
                      onChange={setConfirmPassword}
                      show={showConfirmPassword}
                      onToggle={() => setShowConfirmPassword(!showConfirmPassword)}
                      error={confirmPassword.length > 0 && newPassword !== confirmPassword}
                      helperText={confirmPassword.length > 0 && newPassword !== confirmPassword ? 'Passwords do not match' : undefined}
                    />
                    <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <Button
                        variant="contained"
                        onClick={handleChangePassword}
                        disabled={passwordLoading || !currentPassword || !newPassword || !confirmPassword}
                        startIcon={passwordLoading ? <CircularProgress size={18} /> : undefined}
                      >
                        {passwordLoading ? 'Changing...' : 'Change Password'}
                      </Button>
                    </Box>
                  </Stack>
                </Grid>
              </Grid>
            )}
          </Paper>
        </Grid>

        {/* Subscription Plans */}
        <Grid size={{ xs: 12 }}>
          <Paper sx={cardSx}>
            <Stack direction="row" spacing={1} alignItems="center" mb={2}>
              <StarIcon color="primary" fontSize="small" />
              <Typography variant="h6" fontWeight={600}>Subscription</Typography>
            </Stack>
            <Divider sx={{ mb: 3 }} />

            {planChangeError && (
              <Alert severity="error" sx={{ mb: 2 }} onClose={() => setPlanChangeError(null)}>{planChangeError}</Alert>
            )}

            {subLoading ? (
              <Box display="flex" justifyContent="center" py={3}>
                <CircularProgress size={28} />
              </Box>
            ) : (
              <Grid container spacing={3}>
                {planDetails.map((plan) => {
                  const isCurrent = subscription?.plan === plan.name;
                  const color = planColors[plan.name] || '#6b7280';
                  return (
                    <Grid size={{ xs: 12, md: 4 }} key={plan.name}>
                      <Card
                        sx={{
                          height: '100%',
                          border: isCurrent ? `2px solid ${color}` : '1px solid rgba(255,255,255,0.08)',
                          display: 'flex',
                          flexDirection: 'column',
                        }}
                      >
                        <CardContent sx={{ p: 3, flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
                          {isCurrent && (
                            <Chip
                              label="Current Plan"
                              size="small"
                              sx={{
                                alignSelf: 'flex-end',
                                mb: 1,
                                backgroundColor: `${color}22`,
                                color,
                                fontWeight: 600,
                              }}
                            />
                          )}
                          <Typography variant="h5" fontWeight={700} sx={{ color }} gutterBottom>
                            {plan.name}
                          </Typography>
                          <Stack direction="row" alignItems="baseline" spacing={0.5} mb={2}>
                            <Typography variant="h4" fontWeight={700}>{plan.price}</Typography>
                            <Typography variant="body2" color="text.secondary">{plan.priceLabel}</Typography>
                          </Stack>

                          <List dense disablePadding sx={{ flexGrow: 1 }}>
                            {plan.features.map((f) => (
                              <ListItem key={f.label} disableGutters sx={{ py: 0.25 }}>
                                <ListItemIcon sx={{ minWidth: 28 }}>
                                  {f.included ? (
                                    <CheckIcon sx={{ fontSize: 16, color: '#10b981' }} />
                                  ) : (
                                    <CloseIcon sx={{ fontSize: 16, color: 'text.disabled' }} />
                                  )}
                                </ListItemIcon>
                                <ListItemText
                                  primary={f.label}
                                  primaryTypographyProps={{
                                    variant: 'body2',
                                    color: f.included ? 'text.primary' : 'text.disabled',
                                  }}
                                />
                              </ListItem>
                            ))}
                          </List>

                          <Box mt={2}>
                            <Button
                              fullWidth
                              variant={isCurrent ? 'outlined' : 'contained'}
                              disabled={isCurrent || planChangeLoading !== null}
                              onClick={() => handleChangePlan(plan.name)}
                              startIcon={planChangeLoading === plan.name ? <CircularProgress size={16} /> : undefined}
                              sx={{
                                borderRadius: 2,
                                ...(!isCurrent && {
                                  background: `linear-gradient(135deg, ${color} 0%, ${color}cc 100%)`,
                                }),
                              }}
                            >
                              {isCurrent ? 'Current' : plan.name === 'Free' ? 'Downgrade' : 'Upgrade'}
                            </Button>
                          </Box>
                        </CardContent>
                      </Card>
                    </Grid>
                  );
                })}
              </Grid>
            )}
          </Paper>
        </Grid>

        {/* Danger Zone */}
        <Grid size={{ xs: 12 }}>
          <Paper sx={{ p: 2.5, border: '1px solid', borderColor: 'error.dark' }}>
            <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="space-between">
              <Stack direction="row" spacing={1} alignItems="center">
                <WarningIcon color="error" fontSize="small" />
                <Box>
                  <Typography variant="subtitle1" fontWeight={600} color="error.light">Delete Account</Typography>
                  <Typography variant="caption" color="text.secondary">
                    Permanently delete your account and all associated data
                  </Typography>
                </Box>
              </Stack>
              <Button variant="outlined" color="error" size="small" disabled>Delete Account</Button>
            </Stack>
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
}
