import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Plus,
  RotateCcw,
  SkipForward,
  StepForward,
} from 'lucide-react';
import { queueApi } from '../api/client';

function slugify(value) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function getTodayKolkataDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function formatWaitTime(createdAt) {
  if (!createdAt) return '—';
  const diffMs = Date.now() - new Date(createdAt).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return '0m';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return '<1m';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export function QueuesPage() {
  const [queues, setQueues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');

  const [busyKey, setBusyKey] = useState('');
  const [copiedSlug, setCopiedSlug] = useState('');

  const [selectedSlug, setSelectedSlug] = useState('');
  const [selectedDate, setSelectedDate] = useState(getTodayKolkataDate);
  const [stats, setStats] = useState(null);
  const [statsError, setStatsError] = useState('');

  const fetchQueues = useCallback(async () => {
    try {
      const data = await queueApi.listQueues();
      const list = data.queues || [];
      setQueues(list);
      setSelectedSlug((prev) => {
        if (prev && list.some((q) => q.slug === prev)) return prev;
        return list[0]?.slug || '';
      });
      setError('');
    } catch (err) {
      setError(err.message || 'Failed to load queues');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchStats = useCallback(async (queueSlug, date) => {
    if (!queueSlug) {
      setStats(null);
      return;
    }
    try {
      const data = await queueApi.getStats(queueSlug, date);
      setStats(data);
      setStatsError('');
    } catch (err) {
      setStatsError(err.message || 'Failed to load stats');
    }
  }, []);

  useEffect(() => {
    fetchQueues();
    const timer = setInterval(fetchQueues, 5000);
    return () => clearInterval(timer);
  }, [fetchQueues]);

  useEffect(() => {
    if (!selectedSlug) {
      setStats(null);
      return;
    }
    fetchStats(selectedSlug, selectedDate);
    const timer = setInterval(() => fetchStats(selectedSlug, selectedDate), 5000);
    return () => clearInterval(timer);
  }, [selectedSlug, selectedDate, fetchStats]);

  const handleNameChange = (value) => {
    setName(value);
    if (!slugEdited) {
      setSlug(slugify(value));
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setFormError('');
    const cleanName = name.trim();
    const cleanSlug = slug.trim().toLowerCase();
    if (!cleanName || !cleanSlug) {
      setFormError('Queue name and slug are required');
      return;
    }
    if (!/^[a-z0-9-]{3,40}$/.test(cleanSlug)) {
      setFormError('Slug must be 3–40 characters using lowercase letters, numbers, and hyphens');
      return;
    }

    setCreating(true);
    try {
      const data = await queueApi.createQueue({ name: cleanName, slug: cleanSlug });
      setName('');
      setSlug('');
      setSlugEdited(false);
      if (data?.queue?.slug) {
        setSelectedSlug(data.queue.slug);
      }
      await fetchQueues();
    } catch (err) {
      setFormError(err.message || 'Failed to create queue');
    } finally {
      setCreating(false);
    }
  };

  const runAction = async (key, action) => {
    setBusyKey(key);
    setError('');
    try {
      await action();
      await fetchQueues();
      if (selectedSlug) {
        await fetchStats(selectedSlug, selectedDate);
      }
    } catch (err) {
      setError(err.message || 'Action failed');
    } finally {
      setBusyKey('');
    }
  };

  const copyLink = async (queueSlug) => {
    const url = `${window.location.origin}/q/${queueSlug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(queueSlug);
      setTimeout(() => setCopiedSlug(''), 1500);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS contexts
    }
  };

  const todayDate = getTodayKolkataDate();

  return (
    <main className="container">
      <div className="page-header">
        <h1 className="page-title">Clinic Queues</h1>
      </div>

      {queues.length > 0 && (
        <section className="stats-strip-wrap">
          <div className="stats-strip-header">
            <h2 className="stats-strip-title">
              {selectedDate === todayDate ? 'Today' : `Summary (${selectedDate})`}
            </h2>
            <div className="summary-controls">
              {queues.length > 1 && (
                <select
                  aria-label="Select queue for summary"
                  className="select select-sm"
                  value={selectedSlug}
                  onChange={(e) => setSelectedSlug(e.target.value)}
                >
                  {queues.map((q) => (
                    <option key={q.slug} value={q.slug}>
                      {q.name}
                    </option>
                  ))}
                </select>
              )}
              <input
                aria-label="Summary date"
                type="date"
                className="input input-sm"
                value={selectedDate}
                max={todayDate}
                onChange={(e) => setSelectedDate(e.target.value || todayDate)}
              />
            </div>
          </div>

          {statsError ? (
            <div className="alert alert-error" style={{ margin: '0.6rem 1rem' }}>
              {statsError}
            </div>
          ) : (
            <div className="stats-strip">
              <div className="stats-strip-item">
                <span className="stats-strip-label">Total</span>
                <span className="stats-strip-value">{stats ? stats.total : '—'}</span>
              </div>
              <div className="stats-strip-item">
                <span className="stats-strip-label">Done</span>
                <span className="stats-strip-value">{stats ? stats.done : '—'}</span>
              </div>
              <div className="stats-strip-item">
                <span className="stats-strip-label">Skipped</span>
                <span className="stats-strip-value">{stats ? stats.skipped : '—'}</span>
              </div>
              <div className="stats-strip-item">
                <span className="stats-strip-label">Waiting</span>
                <span className="stats-strip-value">{stats ? stats.waiting : '—'}</span>
              </div>
              <div className="stats-strip-item">
                <span className="stats-strip-label">Avg serve</span>
                <span className="stats-strip-value">
                  {stats ? formatDuration(stats.averageServingSeconds) : '—'}
                </span>
              </div>
            </div>
          )}
        </section>
      )}

      {error && (
        <div className="alert alert-error" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="state-box" style={{ marginBottom: '1.25rem' }}>
          <Loader2 size={28} className="spinner" />
          <p>Loading queues...</p>
        </div>
      ) : queues.length === 0 ? (
        <div className="state-box" style={{ marginBottom: '1.25rem' }}>
          <h3>No queues yet</h3>
          <p>Create a queue below to share a public check-in link with your patients.</p>
        </div>
      ) : (
        <div className="queue-list" style={{ marginBottom: '1.35rem' }}>
          {queues.map((queue) => {
            const publicPath = `/q/${queue.slug}`;
            const publicUrl = `${window.location.origin}${publicPath}`;
            const isQueueBusy = busyKey.startsWith(`${queue.slug}:`);
            const waitingList = queue.waitingList || [];
            const skippedList = queue.skippedList || [];
            const hasWaiting = waitingList.length > 0;
            const hasServing = Boolean(queue.serving);
            const isOpen = queue.isOpen !== false;

            return (
              <section key={queue.id || queue.slug} className="queue-workspace">
                <div className="queue-workspace-header">
                  <div>
                    <div className="queue-title-row">
                      <h2 className="queue-card-title">{queue.name}</h2>
                      <span className={`badge ${isOpen ? 'badge-open' : 'badge-closed'}`}>
                        {isOpen ? 'Open' : 'Closed'}
                      </span>
                    </div>
                    <div className="queue-link-row">
                      <a href={publicPath} target="_blank" rel="noreferrer" className="queue-public-link">
                        <span>{publicUrl}</span>
                        <ExternalLink size={13} />
                      </a>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => copyLink(queue.slug)}
                        title="Copy public link"
                      >
                        {copiedSlug === queue.slug ? <Check size={14} /> : <Copy size={14} />}
                        <span>{copiedSlug === queue.slug ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={isQueueBusy}
                    title="Open / Close for today"
                    onClick={() =>
                      runAction(`${queue.slug}:toggle`, () => queueApi.toggleQueue(queue.slug))
                    }
                  >
                    <span>{isOpen ? 'Close for today' : 'Open for today'}</span>
                  </button>
                </div>

                <div className="now-serving-panel">
                  <div className="now-serving-info">
                    <div>
                      <div className="now-serving-kicker">Now serving</div>
                      <div className="now-serving-number">
                        {queue.serving ? `#${queue.serving.number}` : '—'}
                      </div>
                    </div>
                    {queue.serving ? (
                      <div className="now-serving-patient">
                        <div className="now-serving-name">
                          {queue.serving.firstName} {queue.serving.lastName}
                        </div>
                        <div className="now-serving-meta">
                          Age {queue.serving.age} · {queue.serving.phone}
                        </div>
                      </div>
                    ) : (
                      <div className="now-serving-patient">
                        <div className="now-serving-meta">No patient currently being served</div>
                      </div>
                    )}
                  </div>

                  <div className="now-serving-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-lg"
                      disabled={isQueueBusy || !isOpen || !hasWaiting}
                      onClick={() =>
                        runAction(`${queue.slug}:next`, () => queueApi.nextTicket(queue.slug))
                      }
                    >
                      <StepForward size={18} />
                      <span>Next</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-lg"
                      disabled={isQueueBusy || !isOpen || !hasServing}
                      onClick={() =>
                        runAction(`${queue.slug}:skip`, () => queueApi.skipTicket(queue.slug))
                      }
                    >
                      <SkipForward size={18} />
                      <span>Skip</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-lg"
                      disabled={isQueueBusy || !isOpen || hasWaiting || !hasServing}
                      onClick={() =>
                        runAction(`${queue.slug}:done`, () => queueApi.doneTicket(queue.slug))
                      }
                    >
                      <Check size={18} />
                      <span>Done</span>
                    </button>
                  </div>
                </div>

                <div className="queue-table-section">
                  <h3 className="queue-table-heading">Waiting ({waitingList.length})</h3>
                  {waitingList.length === 0 ? (
                    <p className="waiting-empty">No patients waiting.</p>
                  ) : (
                    <div className="table-wrap">
                      <table className="queue-table">
                        <thead>
                          <tr>
                            <th>Token</th>
                            <th>Name</th>
                            <th>Age</th>
                            <th>Phone</th>
                            <th>Wait time</th>
                          </tr>
                        </thead>
                        <tbody>
                          {waitingList.map((ticket) => (
                            <tr key={ticket.id || ticket.number}>
                              <td className="table-token">#{ticket.number}</td>
                              <td className="table-name">
                                {ticket.firstName} {ticket.lastName}
                              </td>
                              <td>{ticket.age}</td>
                              <td>{ticket.phone}</td>
                              <td>{formatWaitTime(ticket.createdAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="queue-table-section">
                  <h3 className="queue-table-heading">Skipped ({skippedList.length})</h3>
                  {skippedList.length === 0 ? (
                    <p className="waiting-empty">No skipped tickets.</p>
                  ) : (
                    <div className="table-wrap">
                      <table className="queue-table">
                        <thead>
                          <tr>
                            <th>Token</th>
                            <th>Name</th>
                            <th>Age</th>
                            <th>Phone</th>
                            <th>Wait time</th>
                            <th className="table-action-col">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {skippedList.map((ticket) => (
                            <tr key={ticket.id || ticket.number}>
                              <td className="table-token">#{ticket.number}</td>
                              <td className="table-name">
                                {ticket.firstName} {ticket.lastName}
                              </td>
                              <td>{ticket.age}</td>
                              <td>{ticket.phone}</td>
                              <td>{formatWaitTime(ticket.createdAt)}</td>
                              <td className="table-action-col">
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={isQueueBusy || !isOpen}
                                  onClick={() =>
                                    runAction(`${queue.slug}:recall:${ticket.number}`, () =>
                                      queueApi.recallTicket(queue.slug, ticket.number)
                                    )
                                  }
                                >
                                  <RotateCcw size={13} />
                                  <span>Recall</span>
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <section className="card queue-create-card">
        <h2 className="section-title">Create a Queue</h2>
        <form className="queue-create-form" onSubmit={handleCreate}>
          {formError && <div className="alert alert-error">{formError}</div>}

          <div className="form-row">
            <div className="field">
              <label htmlFor="queue-name">Queue name</label>
              <input
                id="queue-name"
                type="text"
                className="input"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Front Desk"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="queue-slug">Public slug</label>
              <input
                id="queue-slug"
                type="text"
                className="input"
                value={slug}
                onChange={(e) => {
                  setSlugEdited(true);
                  setSlug(e.target.value);
                }}
                placeholder="e.g. front-desk"
                minLength={3}
                maxLength={40}
                pattern="[a-z0-9-]{3,40}"
                required
              />
              <small className="field-hint">
                3–40 characters: lowercase letters, numbers, and hyphens only.
              </small>
            </div>
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={creating}>
              {creating ? <Loader2 size={16} className="spinner" /> : <Plus size={16} />}
              <span>{creating ? 'Creating...' : 'Create queue'}</span>
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
