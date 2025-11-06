import { Card, CardContent, Typography, Box } from '@mui/material';
import ReactECharts from 'echarts-for-react';
import { useTheme } from '@mui/material/styles';

interface ChartCardProps {
  title: string;
  subtitle?: string;
  data: Array<{ timestamp: string; value: number }>;
  color?: string;
  height?: number;
  showGrid?: boolean;
  suffix?: string;
}

export default function ChartCard({
  title,
  subtitle,
  data,
  color = '#3b82f6',
  height = 300,
  showGrid = true,
  suffix = '%',
}: ChartCardProps) {
  const theme = useTheme();

  const option = {
    backgroundColor: 'transparent',
    grid: {
      left: '3%',
      right: '4%',
      bottom: '10%',
      top: '15%',
      containLabel: true,
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(0, 0, 0, 0.9)',
      borderColor: 'rgba(255, 255, 255, 0.1)',
      borderWidth: 1,
      textStyle: {
        color: '#fff',
      },
    },
    xAxis: {
      type: 'category',
      data: data.map((d) => d.timestamp),
      boundaryGap: false,
      axisLine: {
        show: showGrid,
        lineStyle: {
          color: 'rgba(255, 255, 255, 0.1)',
        },
      },
      axisTick: {
        show: false,
      },
      axisLabel: {
        color: theme.palette.text.secondary,
        fontSize: 11,
      },
      splitLine: {
        show: false,
      },
    },
    yAxis: {
      type: 'value',
      axisLine: {
        show: false,
      },
      axisTick: {
        show: false,
      },
      axisLabel: {
        color: theme.palette.text.secondary,
        fontSize: 11,
      },
      splitLine: {
        show: showGrid,
        lineStyle: {
          color: 'rgba(255, 255, 255, 0.05)',
          type: 'dashed',
        },
      },
    },
    series: [
      {
        name: title,
        type: 'line',
        smooth: true,
        symbol: 'none',
        sampling: 'lttb',
        itemStyle: {
          color: color,
        },
        lineStyle: {
          width: 2,
        },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              {
                offset: 0,
                color: 'rgba(59, 130, 246, 0.3)',
              },
              {
                offset: 1,
                color: 'rgba(59, 130, 246, 0)',
              },
            ],
          },
        },
        data: data.map((d) => d.value),
      },
    ],
  };

  return (
    <Card>
      <CardContent>
        <Box mb={2}>
          <Typography variant="h6" fontWeight={600}>
            {title}
          </Typography>
          {subtitle && (
            <Typography variant="body2" color="text.secondary">
              {subtitle}
            </Typography>
          )}
        </Box>
        <ReactECharts option={option} style={{ height: `${height}px` }} />
      </CardContent>
    </Card>
  );
}
