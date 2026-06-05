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
      formatter: (params: any) => {
        const point = Array.isArray(params) ? params[0] : params;
        const time = point.axisValue;
        const val = typeof point.value === 'number' ? point.value.toFixed(1) : point.value;
        return `${time}<br/>${point.marker} ${point.seriesName}: <b>${val}${suffix}</b>`;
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
        formatter: (value: number) => `${value}${suffix}`,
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
                color: color + '4D', // 30% opacity
              },
              {
                offset: 1,
                color: color + '00', // 0% opacity
              },
            ],
          },
        },
        data: data.map((d) => d.value),
      },
    ],
  };

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ p: { xs: 1.5, sm: 2, md: 3 }, '&:last-child': { pb: { xs: 1.5, sm: 2, md: 3 } } }}>
        <Box mb={2}>
          <Typography variant="h6" fontWeight={600} sx={{ fontSize: { xs: '1rem', sm: '1.25rem' } }}>
            {title}
          </Typography>
          {subtitle && (
            <Typography variant="body2" color="text.secondary">
              {subtitle}
            </Typography>
          )}
        </Box>
        <ReactECharts option={option} style={{ height: `${height}px`, minHeight: '200px' }} />
      </CardContent>
    </Card>
  );
}
