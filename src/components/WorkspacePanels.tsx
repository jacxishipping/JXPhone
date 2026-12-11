import React, { useEffect, useState } from 'react';
import { Check, Copy, FileCode2, KeyRound, Network, Plus, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CloudDevice, InfraFileItem, McpApiKeyItem, ProxyEndpoint } from '../types/platform.ts';
import { Button, Input, Select, cn } from './ui.tsx';

export function McpKeysView({
  keys,
  devices,
  onRefresh,
}: {
  keys: McpApiKeyItem[];
  devices: CloudDevice[];
  onRefresh: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [scopedDeviceId, setScopedDeviceId] = useState('all');
  const [creating, setCreating] = useState(false);
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return;
    setCreating(true);
    try {
      const res = await authFetch('/api/mcp-keys', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          scopedDeviceIds: scopedDeviceId === 'all' ? null : [scopedDeviceId],
          scopes: ['screen:read', 'input:write', 'apps:manage'],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create key');
      setNewRawToken(data.rawToken);
      setName('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create key');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    const res = await authFetch(`/api/mcp-keys/${id}/revoke`, { method: 'POST' });
    if (res.ok) await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">Issue Scoped MCP API Key</h2>
        <p className="mt-1 text-xs text-slate-500">
          Tokens use SHA-256 server-side hashing and authorize external agents over Streamable HTTP / SSE.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        {newRawToken && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
            <div className="text-xs font-semibold text-emerald-900">
              Copy your new MCP Bearer token now — it will not be shown again
            </div>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 overflow-x-auto rounded border border-emerald-200 bg-white px-3 py-2 font-mono text-xs text-slate-900">
                {newRawToken}
              </code>
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  await navigator.clipboard.writeText(newRawToken);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
        )}

        <form onSubmit={handleCreate} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Key label (e.g. Claude Desktop QA)"
          />
          <Select value={scopedDeviceId} onChange={(e) => setScopedDeviceId(e.target.value)}>
            <option value="all">Scope: All Workspace Devices</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                Device Only: {d.name}
              </option>
            ))}
          </Select>
          <Button type="submit" disabled={creating}>
            <Plus className="h-4 w-4" />
            {creating ? 'Generating...' : 'Generate API Key'}
          </Button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
            <tr>
              <th className="px-4 py-3">Key Name</th>
              <th className="px-4 py-3">Prefix</th>
              <th className="px-4 py-3">Device Scope</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Last Used</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {keys.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-xs text-slate-500">
                  No MCP API keys issued yet. Create one above to connect Claude Desktop, Cursor, or Gemini Live.
                </td>
              </tr>
            ) : (
              keys.map((k) => {
                const revoked = Boolean(k.revokedAt);
                return (
                  <tr key={k.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <span className="inline-flex items-center gap-2">
                        <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                        {k.name}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">{k.keyPrefix}•••</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {k.scopedDeviceIds && k.scopedDeviceIds.length > 0
                        ? `${k.scopedDeviceIds.length} device(s)`
                        : 'All workspace devices'}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium">
                      <span className={revoked ? 'text-red-700' : 'text-emerald-700'}>
                        {revoked ? 'Revoked' : 'Active'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                      {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!revoked && (
                        <Button size="sm" variant="subtleDanger" onClick={() => handleRevoke(k.id)}>
                          Revoke
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ProxiesView({
  proxies,
  onRefresh,
}: {
  proxies: ProxyEndpoint[];
  onRefresh: () => Promise<void>;
}) {
  const [label, setLabel] = useState('');
  const [protocol, setProtocol] = useState<'socks5' | 'http'>('socks5');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('1080');
  const [exitIp, setExitIp] = useState('');
  const [countryCode, setCountryCode] = useState('US');
  const [providerType, setProviderType] = useState<'residential' | 'mobile' | 'datacenter'>('residential');
  const [submitting, setSubmitting] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await authFetch('/api/proxies', {
        method: 'POST',
        body: JSON.stringify({
          label: label.trim(),
          protocol,
          host: host.trim(),
          port: Number(port),
          exitIp: exitIp.trim(),
          countryCode: countryCode.trim().toUpperCase(),
          providerType,
        }),
      });
      if (res.ok) {
        setLabel('');
        setHost('');
        setExitIp('');
        await onRefresh();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await authFetch(`/api/proxies/${id}`, { method: 'DELETE' });
    if (res.ok) await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">Register Per-Container Egress Proxy</h2>
        <p className="mt-1 text-xs text-slate-500">
          Injected transparently into isolated Redroid containers via tun2socks or redsocks.
        </p>

        <form onSubmit={handleAdd} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <Input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (e.g. UK Mobile 5G)" className="lg:col-span-2" />
          <Select value={protocol} onChange={(e) => setProtocol(e.target.value as 'socks5' | 'http')}>
            <option value="socks5">SOCKS5</option>
            <option value="http">HTTP</option>
          </Select>
          <Input required value={host} onChange={(e) => setHost(e.target.value)} placeholder="Proxy hostname" />
          <Input required type="number" value={port} onChange={(e) => setPort(e.target.value)} placeholder="Port" className="font-mono" />
          <Input required value={exitIp} onChange={(e) => setExitIp(e.target.value)} placeholder="Exit IP" className="font-mono" />
          <Select value={providerType} onChange={(e) => setProviderType(e.target.value as 'residential' | 'mobile' | 'datacenter')}>
            <option value="residential">Residential</option>
            <option value="mobile">Mobile 5G</option>
            <option value="datacenter">Datacenter</option>
          </Select>
          <Input required maxLength={2} value={countryCode} onChange={(e) => setCountryCode(e.target.value)} placeholder="CC (US)" className="font-mono uppercase" />
          <Button type="submit" disabled={submitting} className="lg:col-span-2">
            <Plus className="h-4 w-4" />
            {submitting ? 'Saving...' : 'Add Proxy Endpoint'}
          </Button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
            <tr>
              <th className="px-4 py-3">Endpoint Label</th>
              <th className="px-4 py-3">Protocol / Type</th>
              <th className="px-4 py-3">Gateway Host</th>
              <th className="px-4 py-3">Exit IP</th>
              <th className="px-4 py-3">Region</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {proxies.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3 font-medium text-slate-900">
                  <span className="inline-flex items-center gap-2">
                    <Network className="h-3.5 w-3.5 text-slate-400" />
                    {p.label}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  <span className="font-mono uppercase">{p.protocol}</span> · {p.providerType}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                  {p.host}:{p.port}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-slate-900 tabular-nums">{p.exitIp}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-700">{p.countryCode}</td>
                <td className="px-4 py-3 text-right">
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => handleDelete(p.id)}
                    aria-label={`Delete ${p.label}`}
                    className="text-slate-500 hover:text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ArchitectureExplorerView() {
  const [files, setFiles] = useState<InfraFileItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('compose');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await authFetch('/api/infra/files');
        if (res.ok) {
          const data = await res.json();
          setFiles(data.files ?? []);
          if (data.files?.[0]) setSelectedId(data.files[0].id);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const current = files.find((f) => f.id === selectedId) ?? files[0] ?? null;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="rounded-xl border border-slate-200 bg-white lg:col-span-4">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Monorepo & Infrastructure Files</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Redroid runtime, Python ring-buffer vision streamer, Drizzle schema, and MCP SDK server.
          </p>
        </div>
        <div className="divide-y divide-slate-200">
          {loading ? (
            <div className="p-6 text-xs text-slate-500">Loading repository files...</div>
          ) : (
            files.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedId(f.id)}
                className={cn(
                  'flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors cursor-pointer',
                  selectedId === f.id ? 'bg-blue-50/70 text-blue-900' : 'hover:bg-slate-50 text-slate-800',
                )}
              >
                <FileCode2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-xs font-medium truncate">{f.label}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {f.category} · {f.lines} lines
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-950 lg:col-span-8">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <div className="min-w-0">
            <div className="font-mono text-xs font-medium text-slate-100 truncate">
              {current?.label ?? 'Select a file'}
            </div>
            <div className="text-[11px] text-slate-400">{current?.category}</div>
          </div>
          {current && (
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(current.content);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Source'}
            </Button>
          )}
        </div>
        <pre className="max-h-[680px] flex-1 overflow-auto p-5 font-mono text-xs leading-relaxed text-slate-200">
          {current?.content ?? ''}
        </pre>
      </div>
    </div>
  );
}
