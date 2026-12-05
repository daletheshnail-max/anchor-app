/**
 * @vitest-environment happy-dom
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, beforeEach } from 'vitest';
import {
  CRISIS,
  STORE_KEY,
  CrisisFallback,
  ErrorBoundary,
  GroundingTechnique,
  freshState,
  loadState,
  reducer,
} from '../src/app.jsx';
import { appBootFromHash } from '../src/route.js';

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

beforeEach(() => {
  globalThis.localStorage = memoryStorage();
});

describe('crisis lines', () => {
  it('keeps the verified South African numbers and dialable tel links', () => {
    expect(CRISIS.map((c) => [c.label, c.tel, c.show, c.sub])).toEqual([
      ['SADAG Suicide Crisis Line', '0800567567', '0800 567 567', '24 hours'],
      ['DSD Substance Abuse Helpline', '0800121314', '0800 12 13 14', '24 hours · SMS 32312'],
      ['Cipla Mental Health', '0800456789', '0800 456 789', '24 hours · SMS 31393'],
      ['SADAG office, 8am–8pm', '0112344837', '011 234 4837', 'office hours, not 24 hours'],
      ['Emergency', '112', '112', 'mobile'],
    ]);
    for (const contact of CRISIS) {
      expect(contact.tel).toMatch(/^\d+$/);
    }
  });

  it('shows those numbers when a widget crashes', async () => {
    function Boom() {
      throw new Error('widget failed');
    }
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    const origError = console.error;
    const origWarn = console.warn;
    console.error = (...args) => {
      const text = args.map((arg) => (typeof arg === 'string' ? arg : arg instanceof Error ? arg.message : '')).join(' ');
      if (text.includes('widget failed') || text.includes('The above error occurred')) return;
      origError(...args);
    };
    console.warn = (...args) => {
      const text = args.map((arg) => String(arg)).join(' ');
      if (text.includes('ErrorBoundary caught')) return;
      origWarn(...args);
    };
    let html = '';
    try {
      flushSync(() => {
        root.render(
          React.createElement(
            ErrorBoundary,
            { fallback: React.createElement(CrisisFallback, { onClose() {} }) },
            React.createElement(Boom),
          ),
        );
      });
      html = el.innerHTML;
    } finally {
      console.error = origError;
      console.warn = origWarn;
    }
    expect(html).toContain("You're not alone");
    for (const contact of CRISIS) {
      expect(html).toContain('href="tel:' + contact.tel + '"');
      expect(html).toContain(contact.show);
      expect(html).toContain(contact.label);
    }
    flushSync(() => {
      root.unmount();
    });
    el.remove();
  });

  it('renders the 5-4-3-2-1 grounding list without throwing', () => {
    const errors = [];
    const orig = console.error;
    console.error = (...args) => {
      const text = args.map((arg) => (typeof arg === 'string' ? arg : '')).join(' ');
      if (text.includes('collapsible') || text.includes('defaultOpen')) return;
      errors.push(text);
      orig(...args);
    };
    try {
      const html = renderToStaticMarkup(React.createElement(GroundingTechnique));
      expect(html).toContain('See 5 things');
      expect(html).toContain('Hear 4 sounds');
      expect(html).toContain('0/5');
      expect(html).toContain('Something blue');
      expect(errors).toEqual([]);
    } finally {
      console.error = orig;
    }
  });
});

describe('SOS entry', () => {
  it('boots SOS only from an exact sos=1 on the app path', () => {
    expect(appBootFromHash('#/app?sos=1')).toMatchObject({ path: '/app', bootSOS: true });
    expect(appBootFromHash('#/app?x=2&sos=1')).toMatchObject({ path: '/app', bootSOS: true });
    expect(appBootFromHash('#/app?sos=1&x=2').bootSOS).toBe(true);
    expect(appBootFromHash('#/app').bootSOS).toBe(false);
    expect(appBootFromHash('#/app?sos=10').bootSOS).toBe(false);
    expect(appBootFromHash('#/app?sos=1extra').bootSOS).toBe(false);
    expect(appBootFromHash('#/app?SOS=1').bootSOS).toBe(false);
    expect(appBootFromHash('#/app?foo=sos=1').bootSOS).toBe(false);
    expect(appBootFromHash('#/support?sos=1')).toMatchObject({ path: '/support', bootSOS: false });
    expect(appBootFromHash('')).toMatchObject({ path: '/', query: '', bootSOS: false });
    expect(appBootFromHash('#/terms').path).toBe('/terms');
    expect(appBootFromHash('#app').path).toBe('/app');
  });
});

describe('saved state', () => {
  it('replaces stale official lines and keeps personal contacts and sobriety', () => {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      user: { displayName: 'Alex' },
      recovery: {
        contacts: [{ label: 'Old line', tel: '000', show: '000' }],
        personal: [{ label: 'Sam', tel: '0820000000' }],
        sobriety: { startDate: '2020-01-01T00:00:00.000Z', longestStreakDays: 12, totalDaysClean: 40 },
        crisisPlan: { steps: ['call Sam', '', ''], safePerson: 'Sam', whatHelps: 'walk' },
      },
    }));

    const loaded = loadState();

    expect(loaded.user.displayName).toBe('Alex');
    expect(loaded.user.preferences.waterGoal).toBe(8);
    expect(loaded.recovery.contacts.map((c) => c.tel)).toEqual(CRISIS.map((c) => c.tel));
    expect(loaded.recovery.contacts[0]).not.toBe(CRISIS[0]);
    expect(loaded.recovery.personal).toEqual([{ label: 'Sam', tel: '0820000000' }]);
    expect(loaded.recovery.sobriety.startDate).toBe('2020-01-01T00:00:00.000Z');
    expect(loaded.recovery.sobriety.totalDaysClean).toBe(40);
    expect(loaded.recovery.crisisPlan.safePerson).toBe('Sam');
    expect(loaded.recovery.crisisPlan.steps).toEqual(['call Sam', '', '']);
    expect(loaded.ui.homeMode).toBe('simple');
    expect(loaded.agentBridge.config.enabled).toBe(false);
    expect(CRISIS[0].tel).toBe('0800567567');
  });

  it('refreshes official lines again after an in-memory contact edit is saved', () => {
    let state = freshState();
    state = reducer(state, {
      type: 'SET_CONTACTS',
      contacts: [{ label: 'Wrong', tel: '123', show: '123' }],
    });
    state = reducer(state, {
      type: 'SET_PERSONAL',
      personal: [{ label: 'Sam', tel: '082' }],
    });
    localStorage.setItem(STORE_KEY, JSON.stringify(state));

    const loaded = loadState();
    expect(loaded.recovery.contacts.map((c) => c.tel)).toEqual(CRISIS.map((c) => c.tel));
    expect(loaded.recovery.personal).toEqual([{ label: 'Sam', tel: '082' }]);
  });

  it('returns a fresh book and parks unreadable data when storage is corrupt', () => {
    const orig = console.warn;
    console.warn = () => {};
    try {
      localStorage.setItem(STORE_KEY, '{');
      const loaded = loadState();
      expect(loaded.recovery.contacts.map((c) => c.tel)).toEqual(CRISIS.map((c) => c.tel));
      expect(localStorage.getItem(STORE_KEY + '.corrupt')).toBe('{');

      globalThis.localStorage = memoryStorage({ [STORE_KEY]: 'null' });
      localStorage.setItem = () => {
        throw new Error('quota');
      };
      expect(() => loadState()).not.toThrow();
      expect(loadState().user.displayName).toBe('Dale');
    } finally {
      console.warn = orig;
    }
  });
});

describe('recovery and daily logs', () => {
  it('keeps lifetime clean days when a streak ends, including a future start date', () => {
    const started = new Date(Date.now() - 10 * 86400000 - 1000).toISOString();
    let state = freshState();
    state = {
      ...state,
      recovery: {
        ...state.recovery,
        sobriety: { startDate: started, longestStreakDays: 4, totalDaysClean: 20 },
      },
    };

    const slipped = reducer(state, { type: 'RELAPSE', entry: { note: 'slip' } });
    expect(slipped.recovery.sobriety.totalDaysClean).toBe(30);
    expect(slipped.recovery.sobriety.longestStreakDays).toBe(10);
    expect(Date.parse(slipped.recovery.sobriety.startDate)).toBeGreaterThan(Date.parse(started));
    expect(slipped.recovery.relapseLog[0].note).toBe('slip');

    const future = reducer({
      ...freshState(),
      recovery: {
        ...freshState().recovery,
        sobriety: {
          startDate: new Date(Date.now() + 3 * 86400000).toISOString(),
          longestStreakDays: 7,
          totalDaysClean: 15,
        },
      },
    }, { type: 'RELAPSE', entry: {} });
    expect(future.recovery.sobriety.totalDaysClean).toBe(15);
    expect(future.recovery.sobriety.longestStreakDays).toBe(7);

    const missing = reducer({
      ...freshState(),
      recovery: {
        ...freshState().recovery,
        sobriety: { startDate: new Date(Date.now() - 2 * 86400000 - 1000).toISOString() },
      },
    }, { type: 'RELAPSE', entry: {} });
    expect(missing.recovery.sobriety.totalDaysClean).toBe(2);
    expect(missing.recovery.sobriety.longestStreakDays).toBe(2);
  });

  it('does not let water, habits, or a second intention completion go backwards', () => {
    let state = reducer(freshState(), { type: 'WATER_LOG', delta: -3 });
    expect(state.anchor.waterLog[0].count).toBe(0);
    state = reducer(state, { type: 'WATER_LOG' });
    expect(state.anchor.waterLog[0].count).toBe(1);
    state = reducer(state, { type: 'WATER_LOG', delta: -5 });
    expect(state.anchor.waterLog[0].count).toBe(0);

    state = reducer(freshState(), { type: 'ADD_HABIT', label: 'Meds' });
    const id = state.anchor.habits[0].id;
    state = reducer(state, { type: 'TOGGLE_HABIT', id });
    const doneKey = state.anchor.habitLog[0].key;
    expect(doneKey.startsWith(id + ':')).toBe(true);
    expect(doneKey.includes(':rest:')).toBe(false);

    state = reducer(state, { type: 'HABIT_REST', id });
    expect(state.anchor.habitLog.map((e) => e.key)).toEqual([doneKey.replace(id + ':', id + ':rest:')]);

    state = reducer(state, { type: 'TOGGLE_HABIT', id });
    expect(state.anchor.habitLog.map((e) => e.key)).toEqual([doneKey]);
    state = reducer(state, { type: 'TOGGLE_HABIT', id });
    expect(state.anchor.habitLog).toEqual([]);

    const once = reducer(freshState(), { type: 'COMPLETE_INTENTION' });
    expect(reducer(once, { type: 'COMPLETE_INTENTION' })).toBe(once);

    let rated = reducer(freshState(), { type: 'DAY_RATING', rating: 2, note: 'hard' });
    rated = reducer(rated, { type: 'DAY_RATING', rating: 4, note: 'later' });
    expect(rated.anchor.dayRatings).toHaveLength(1);
    expect(rated.anchor.dayRatings[0].rating).toBe(4);
  });

  it('keeps one intention list per week and caps the outbound event queue', () => {
    let state = freshState();
    state = reducer(state, { type: 'SET_WEEKLY_INTENTIONS', week: '2026-W23', intentions: ['a', 'b', 'c'] });
    state = reducer(state, { type: 'SET_WEEKLY_INTENTIONS', week: '2026-W23', intentions: ['x', '', ''] });
    state = reducer(state, { type: 'SET_WEEKLY_INTENTIONS', week: '2026-W24', intentions: ['n', '', ''] });
    expect(state.anchor.weeklyIntentions.map((w) => w.week)).toEqual(['2026-W24', '2026-W23']);
    expect(state.anchor.weeklyIntentions[1].intentions).toEqual(['x', '', '']);

    for (let i = 0; i < 205; i += 1) {
      state = reducer(state, { type: 'EMIT', event: 'nudge', payload: { i } });
    }
    expect(state.agentBridge.pendingEvents).toHaveLength(200);
    expect(state.agentBridge.pendingEvents[0].payload.i).toBe(5);
    expect(state.agentBridge.pendingEvents.at(-1).payload.i).toBe(204);
  });
});
