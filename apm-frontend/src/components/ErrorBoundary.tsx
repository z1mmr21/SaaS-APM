import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Box, Typography, Button, Paper } from '@mui/material';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ErrorBoundary] Caught error:', error, errorInfo);
    this.setState({ errorInfo });
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const { error, errorInfo } = this.state;

      return (
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: '100vh',
            p: 3,
            bgcolor: 'background.default',
          }}
        >
          <Paper
            elevation={0}
            sx={{
              maxWidth: 640,
              width: '100%',
              p: 4,
              border: '1px solid',
              borderColor: 'error.dark',
              borderRadius: 2,
            }}
          >
            <Typography variant="h5" color="error.light" gutterBottom sx={{ fontWeight: 600 }}>
              Something went wrong
            </Typography>

            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              An unexpected error occurred. You can try reloading the page.
            </Typography>

            <Box
              sx={{
                bgcolor: '#0d0d0d',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: 1,
                p: 2,
                mb: 3,
                maxHeight: 300,
                overflow: 'auto',
              }}
            >
              <Typography
                component="pre"
                sx={{
                  fontFamily: '"Fira Code", "JetBrains Mono", "Cascadia Code", monospace',
                  fontSize: '0.8rem',
                  color: '#ef4444',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  m: 0,
                }}
              >
                {error?.toString()}
              </Typography>

              {errorInfo?.componentStack && (
                <Typography
                  component="pre"
                  sx={{
                    fontFamily: '"Fira Code", "JetBrains Mono", "Cascadia Code", monospace',
                    fontSize: '0.75rem',
                    color: 'text.secondary',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    m: 0,
                    mt: 1.5,
                  }}
                >
                  {errorInfo.componentStack}
                </Typography>
              )}
            </Box>

            <Button
              variant="contained"
              color="error"
              onClick={this.handleReload}
              sx={{ fontWeight: 600 }}
            >
              Reload
            </Button>
          </Paper>
        </Box>
      );
    }

    return this.props.children;
  }
}
