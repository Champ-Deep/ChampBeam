import { useState, useCallback, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Copy, Globe, Monitor, Smartphone, Tablet,
  MousePointer, Users, MapPin, Shield,
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { LoadFailed } from '../components/LoadFailed';
import { isLoadFailure } from '../lib/loadError';
import { Card, CardHeader, CardTitle, Button, Badge, LoadingSpinner, EmptyState } from '../components/ui';
import { plural, visitorLabel } from '../lib/format';
import { DateRangePicker } from '../components/ui/DateRangePicker';
import { ExportButton } from '../components/ui/ExportButton';
import { GeoChart } from '../components/ui/GeoChart';
import { JourneysSection } from '../components/JourneysSection';
import { utmApi } from '../api/utm';
import type { LinkPerformanceItem, ClickEvent, GeoBreakdownItem, DeviceBreakdown, DateRangeOpts } from '../api/utm';

const TOOLTIP_STYLE = {
  backgroundColor: 'white',
  border: '1px solid #e5e7eb',
  borderRadius: '8px',
  boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
};

function DeviceIcon({ type, className }: { type: string | null; className?: string }) {
  const t = (type || '').toLowerCase();
  if (t.includes('mobile') || t.includes('phone')) return <Smartphone className={className} />;
  if (t.includes('tablet')) return <Tablet className={className} />;
  return <Monitor className={className} />;
}

export function LinkAnalyticsPage() {
  const { linkId } = useParams<{ linkId: string }>();
  const navigate = useNavigate();

  const [linkInfo, setLinkInfo] = useState<LinkPerformanceItem | null>(null);
  const [clickEvents, setClickEvents] = useState<ClickEvent[]>([]);
  const [geoBreakdown, setGeoBreakdown] = useState<GeoBreakdownItem[]>([]);
  const [geoLevel, setGeoLevel] = useState<'country' | 'region' | 'city'>('country');
  const [deviceBreakdown, setDeviceBreakdown] = useState<DeviceBreakdown | null>(null);
  const [dateRange, setDateRange] = useState<DateRangeOpts>({ days: 30 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);

  const loadData = useCallback(async () => {
    if (!linkId) return;
    try {
      setLoading(true);
      setLoadError(null);
      const [found, events, geo, devices] = await Promise.all([
        utmApi.getLink(linkId),
        utmApi.getLinkClickEvents(linkId, dateRange),
        utmApi.getLinkGeoBreakdown(linkId, { ...dateRange, level: geoLevel }),
        utmApi.getLinkDeviceBreakdown(linkId, dateRange),
      ]);

      setLinkInfo(found);
      setClickEvents(events);
      setGeoBreakdown(geo);
      setDeviceBreakdown(devices);
    } catch (err) {
      setLinkInfo(null);
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [linkId, dateRange, geoLevel]);

  useEffect(() => { void loadData(); }, [loadData]);

  const handleGeoLevelChange = async (level: 'country' | 'region' | 'city') => {
    setGeoLevel(level);
    if (!linkId) return;
    try {
      const geo = await utmApi.getLinkGeoBreakdown(linkId, { ...dateRange, level });
      setGeoBreakdown(geo);
    } catch {
      // graceful
    }
  };

  const handleCopyRedirectUrl = async () => {
    const url = linkInfo?.redirect_url || linkInfo?.tracked_url;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Redirect URL copied to clipboard');
    } catch {
      toast.error('Failed to copy URL');
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto py-8 px-4">
        <LoadingSpinner />
      </div>
    );
  }

  if (!linkInfo && isLoadFailure(loadError)) {
    return (
      <div className="max-w-6xl mx-auto py-8 px-4 space-y-6">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)} leftIcon={<ArrowLeft className="h-4 w-4" />}>
          Back
        </Button>
        <LoadFailed error={loadError} onRetry={() => void loadData()} what="this link's analytics" />
      </div>
    );
  }

  if (!linkInfo) {
    return (
      <div className="max-w-6xl mx-auto py-8 px-4 space-y-6">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)} leftIcon={<ArrowLeft className="h-4 w-4" />}>
          Back
        </Button>
        <EmptyState
          icon={Globe}
          title="Link Not Found"
          description="We couldn't find analytics for this link. It may have been deleted or you don't have access."
        />
      </div>
    );
  }

  const truncatedUrl =
    linkInfo.original_url.length > 60
      ? linkInfo.original_url.slice(0, 60) + '...'
      : linkInfo.original_url;

  // Device chart
  const deviceChartData = (deviceBreakdown?.devices || [])
    .sort((a, b) => b.clicks - a.clicks)
    .map((item) => ({
      name: item.device_type || 'Unknown',
      clicks: item.clicks,
    }));

  // Browser chart
  const browserChartData = (deviceBreakdown?.browsers || [])
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 8)
    .map((item) => ({
      name: item.browser || 'Unknown',
      clicks: item.clicks,
    }));

  const topCountry = geoBreakdown.length > 0
    ? [...geoBreakdown].sort((a, b) => b.clicks - a.clicks)[0]?.country || 'Unknown' // same label as GeoChart for rows with no country
    : null;

  const topDevice = deviceBreakdown?.devices?.length
    ? [...deviceBreakdown.devices].sort((a, b) => b.clicks - a.clicks)[0]?.device_type
    : null;

  // VPN count from click events
  const vpnClicks = clickEvents.filter((e) => e.is_vpn).length;

  return (
    <div className="max-w-6xl mx-auto py-8 px-4 space-y-6">
      {/* Header */}
      <div className="space-y-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate(-1)}
          leftIcon={<ArrowLeft className="h-4 w-4" />}
        >
          Back
        </Button>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold text-slate-900 truncate" title={linkInfo.original_url}>
                {truncatedUrl}
              </h1>
              {linkInfo.short_code && (
                <Badge variant="info" size="sm">
                  {linkInfo.short_code}
                </Badge>
              )}
            </div>
            {linkInfo.utm_source && (
              <p className="text-sm text-slate-500 mt-1">
                {[linkInfo.utm_source, linkInfo.utm_medium, linkInfo.utm_campaign]
                  .filter(Boolean)
                  .join(' / ')}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyRedirectUrl}
              leftIcon={<Copy className="h-4 w-4" />}
              disabled={!linkInfo.redirect_url && !linkInfo.tracked_url}
            >
              Copy Redirect URL
            </Button>
            <ExportButton onExport={() => utmApi.exportClickEvents(dateRange)} />
          </div>
        </div>

        {/* Date range picker */}
        <DateRangePicker defaultDays={30} onRangeChange={setDateRange} />
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="bg-gradient-to-br from-green-50 to-green-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-green-600 font-medium">Total Clicks</p>
              <p className="text-2xl font-bold text-green-900">
                {(linkInfo.click_count ?? 0).toLocaleString()}
              </p>
            </div>
            <div className="w-12 h-12 bg-green-200 rounded-lg flex items-center justify-center">
              <MousePointer className="w-6 h-6 text-green-600" />
            </div>
          </div>
        </Card>

        <Card className="bg-gradient-to-br from-purple-50 to-purple-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-purple-600 font-medium">Unique Clicks</p>
              <p className="text-2xl font-bold text-purple-900">
                {(linkInfo.unique_clicks ?? 0).toLocaleString()}
              </p>
            </div>
            <div className="w-12 h-12 bg-purple-200 rounded-lg flex items-center justify-center">
              <Users className="w-6 h-6 text-purple-600" />
            </div>
          </div>
        </Card>

        <Card className="bg-gradient-to-br from-blue-50 to-blue-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-blue-600 font-medium">Top Country</p>
              <p className="text-2xl font-bold text-blue-900">
                {topCountry || '\u2014'}
              </p>
            </div>
            <div className="w-12 h-12 bg-blue-200 rounded-lg flex items-center justify-center">
              <MapPin className="w-6 h-6 text-blue-600" />
            </div>
          </div>
        </Card>

        <Card className="bg-gradient-to-br from-amber-50 to-amber-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-amber-600 font-medium">Top Device</p>
              <p className="text-2xl font-bold text-amber-900">
                {topDevice || '\u2014'}
              </p>
            </div>
            <div className="w-12 h-12 bg-amber-200 rounded-lg flex items-center justify-center">
              <DeviceIcon type={topDevice ?? null} className="w-6 h-6 text-amber-600" />
            </div>
          </div>
        </Card>

        <Card className="bg-gradient-to-br from-red-50 to-red-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-red-600 font-medium">VPN/Proxy</p>
              <p className="text-2xl font-bold text-red-900">{vpnClicks}</p>
              {clickEvents.length > 0 && (
                <p className="text-xs text-red-500">
                  {((vpnClicks / clickEvents.length) * 100).toFixed(1)}%
                </p>
              )}
            </div>
            <div className="w-12 h-12 bg-red-200 rounded-lg flex items-center justify-center">
              <Shield className="w-6 h-6 text-red-600" />
            </div>
          </div>
        </Card>
      </div>

      <JourneysSection assetType="link" assetId={linkId} />

      {/* Device + Browser Breakdown (shown first, always works, even on localhost) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Device Breakdown</CardTitle>
          </CardHeader>
          <div className="h-64">
            {deviceChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deviceChartData} layout="vertical" margin={{ left: 10, right: 20, top: 5, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" horizontal={false} />
                  <XAxis type="number" stroke="#9ca3af" tick={{ fontSize: 12 }} allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    stroke="#9ca3af"
                    width={90}
                    tick={{ fontSize: 13, fontWeight: 500 }}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(value) => [Number(value).toLocaleString(), 'Clicks']}
                    cursor={{ fill: 'rgba(16, 185, 129, 0.06)' }}
                  />
                  <Bar
                    dataKey="clicks"
                    fill="#10b981"
                    radius={[0, 6, 6, 0]}
                    name="Clicks"
                    barSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-full text-gray-500">
                <div className="text-center">
                  <Monitor className="w-10 h-10 mx-auto mb-2 opacity-40" />
                  <p>No device data yet</p>
                </div>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Browser Breakdown</CardTitle>
          </CardHeader>
          <div className="h-64">
            {browserChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={browserChartData} layout="vertical" margin={{ left: 10, right: 20, top: 5, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" horizontal={false} />
                  <XAxis type="number" stroke="#9ca3af" tick={{ fontSize: 12 }} allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    stroke="#9ca3af"
                    width={90}
                    tick={{ fontSize: 13, fontWeight: 500 }}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(value) => [Number(value).toLocaleString(), 'Clicks']}
                    cursor={{ fill: 'rgba(139, 92, 246, 0.06)' }}
                  />
                  <Bar
                    dataKey="clicks"
                    fill="#8b5cf6"
                    radius={[0, 6, 6, 0]}
                    name="Clicks"
                    barSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-full text-gray-500">
                <div className="text-center">
                  <Globe className="w-10 h-10 mx-auto mb-2 opacity-40" />
                  <p>No browser data yet</p>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Geo Breakdown */}
      <Card>
        <CardHeader>
          <CardTitle>Geo Breakdown</CardTitle>
          {geoBreakdown.length > 0 ? (
            <span className="text-sm text-slate-500">
              {plural(geoBreakdown.length, 'location')}
            </span>
          ) : (
            <span className="text-xs text-slate-500">
              Geo data requires non-localhost traffic
            </span>
          )}
        </CardHeader>
        <GeoChart data={geoBreakdown} level={geoLevel} onLevelChange={handleGeoLevelChange} />
      </Card>

      {/* Recent Click Events */}
      <Card padding="none">
        <div className="p-6 pb-0">
          <CardHeader>
            <CardTitle>Recent Click Events</CardTitle>
            {clickEvents.length > 0 && (
              <span className="text-sm text-slate-500">
                {clickEvents.length} {clickEvents.length === 1 ? 'event' : 'events'}
              </span>
            )}
          </CardHeader>
            {clickEvents.length > 0 && <p className="pb-2 text-xs text-slate-500 lg:hidden">Scroll the table sideways for Company, Country, Device and more.</p>}
        </div>

        {clickEvents.length > 0 ? (
          <div className="max-h-96 overflow-auto" tabIndex={0} role="region" aria-label="Recent events, scrolls sideways">
            <table className="w-full">
              <thead className="bg-gray-50 sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Time</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider" title="Same label, same visitor: by browser cookie, or by IP address when there is none">Visitor</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">IP</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Company</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Country</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Region</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Device</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Browser</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Referrer</th>
                  <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">VPN / ISP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {clickEvents.map((event) => (
                  <tr key={event.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 text-sm text-slate-600 whitespace-nowrap">
                      {event.clicked_at
                        ? formatDistanceToNow(new Date(event.clicked_at), { addSuffix: true })
                        : '--'}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-600 whitespace-nowrap" title={visitorLabel(event.visitor_key)?.how}>{visitorLabel(event.visitor_key)?.label ?? '--'}</td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-600 whitespace-nowrap">{event.ip_address || '--'}</td>
                    <td className="px-4 py-3 text-sm text-slate-700" title={event.company_domain || undefined}>
                      {event.company_name || <span className="text-gray-500">--</span>}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-700">
                      <span className="inline-flex items-center gap-1.5">
                        {event.country_code && (
                          <span className="text-xs font-mono text-slate-500">{event.country_code}</span>
                        )}
                        {event.country || '--'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600">
                      {event.city && event.region
                        ? `${event.city}, ${event.region}`
                        : event.region || event.city || '--'}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <DeviceIcon type={event.device_type} className="w-3.5 h-3.5 text-slate-500" />
                        {event.device_type || '--'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600">
                      {event.browser || '--'}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-500 max-w-[200px] truncate" title={event.referrer || undefined}>
                      {event.referrer
                        ? (() => {
                            try {
                              return new URL(event.referrer).hostname;
                            } catch {
                              return event.referrer;
                            }
                          })()
                        : <span className="text-gray-500">direct</span>}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {event.is_vpn ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Badge variant="danger" size="sm">VPN</Badge>
                          {event.asn_org && (
                            <span className="text-xs text-gray-500" title={event.asn_org}>
                              {event.asn_org.length > 20 ? event.asn_org.slice(0, 20) + '...' : event.asn_org}
                            </span>
                          )}
                        </div>
                      ) : event.asn_org ? (
                        <span className="text-xs text-gray-500" title={event.asn_org}>
                          {event.asn_org.length > 20 ? event.asn_org.slice(0, 20) + '...' : event.asn_org}
                        </span>
                      ) : (
                        <span className="text-gray-500">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-6 pb-6">
            <div className="flex items-center justify-center h-32 text-gray-500">
              <div className="text-center">
                <MousePointer className="w-8 h-8 mx-auto mb-2 opacity-40" />
                <p>No click events recorded yet</p>
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
