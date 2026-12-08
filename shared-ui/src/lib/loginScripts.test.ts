// The two scripts the shell runs in a page when the user asks to fill or save a
// login (core-vault/src/page_scripts), evaluated exactly as they ship.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import captureSource from '../../../core-vault/src/page_scripts/login_capture.js?raw';
import codeSource from '../../../core-vault/src/page_scripts/code_fill.js?raw';
import fillSource from '../../../core-vault/src/page_scripts/login_fill.js?raw';
import signupSource from '../../../core-vault/src/page_scripts/signup_fill.js?raw';

const load = <T>(source: string) => (0, eval)(source) as T;
const fill = load<(login: { origin: string; username: string; password: string }) => string>(fillSource);
const capture = load<() => { username: string; password: string; title: string } | null>(captureSource);

const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const login = (over: Partial<{ origin: string; username: string }> = {}) => ({
  origin: location.origin,
  username: 'ada',
  password: 'gizli',
  ...over,
});

beforeEach(() => {
  document.body.innerHTML = '';
  document.title = 'Giriş';
});

describe('filling a one-time code', () => {
  const code = load<(job: { origin: string; code: string }) => string>(codeSource.trim().replace(/;$/, ''));
  const job = { origin: location.origin, code: '123456' };
  // jsdom lays nothing out: every field counts as visible.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  });

  it('writes into the code box, or one digit per box', () => {
    document.body.innerHTML = '<input id="p" name="postcode"><input id="c" name="otp">';
    expect(code(job)).toBe('ok');
    expect([input('c').value, input('p').value]).toEqual(['123456', '']);
    document.body.innerHTML = '<input maxlength="1">'.repeat(6);
    expect(code(job)).toBe('ok');
    expect([...document.querySelectorAll('input')].map((i) => i.value).join('')).toBe('123456');
  });

  it('leaves other pages and other fields alone', () => {
    document.body.innerHTML = '<input id="c" name="promo_code"><input id="p" type="password" name="code">';
    expect(code(job)).toBe('no_form');
    expect(code({ ...job, origin: 'https://elsewhere.example' })).toBe('origin');
    expect([input('c').value, input('p').value]).toEqual(['', '']);
  });
});

describe('filling a login', () => {
  it('fills the user name above the password field and tells the page', () => {
    document.body.innerHTML = `
      <form><input id="q" type="search"><input id="u" type="email"><input id="p" type="password"></form>`;
    const heard = vi.fn();
    document.addEventListener('input', heard);
    document.addEventListener('change', heard);
    expect(fill(login())).toBe('ok');
    expect([input('u').value, input('p').value, input('q').value]).toEqual(['ada', 'gizli', '']);
    expect(heard).toHaveBeenCalledTimes(4);
    document.removeEventListener('input', heard);
    document.removeEventListener('change', heard);
  });

  it('does nothing on any other origin', () => {
    document.body.innerHTML = '<input id="u"><input id="p" type="password">';
    expect(fill(login({ origin: 'https://other.example' }))).toBe('origin');
    expect([input('u').value, input('p').value]).toEqual(['', '']);
  });

  it('skips hidden and disabled fields', () => {
    document.body.innerHTML = `
      <div style="display:none"><input id="trap" type="password"></div>
      <input id="off" type="password" disabled>
      <input id="u" name="user"><input id="p" type="password">`;
    expect(fill(login())).toBe('ok');
    expect([input('trap').value, input('off').value, input('p').value]).toEqual(['', '', 'gizli']);
  });

  it('fills only the name on a first step, and says when there is no form', () => {
    document.body.innerHTML = '<input id="u" name="username">';
    expect(fill(login())).toBe('user_only');
    expect(input('u').value).toBe('ada');
    document.body.innerHTML = '<input id="x" name="search">';
    expect(fill(login())).toBe('no_form');
    expect(input('x').value).toBe('');
  });
});

describe('reading a login to save', () => {
  it('returns what the user typed', () => {
    document.body.innerHTML = `<form><input value="ada@example.org" type="email"><input value="gizli" type="password"></form>`;
    expect(capture()).toEqual({ username: 'ada@example.org', password: 'gizli', title: 'Giriş' });
  });

  it('takes the new password on a change-password form', () => {
    document.body.innerHTML = `
      <input value="ada"><input type="password" value="eski"><input type="password" value="yeni">`;
    expect(capture()).toMatchObject({ username: 'ada', password: 'yeni' });
  });

  it('returns nothing without a typed password', () => {
    document.body.innerHTML = '<input value="ada"><input type="password">';
    expect(capture()).toBeNull();
  });
});

describe('filling a sign-up form with an alias', () => {
  const signup = load<(job: { origin: string; address: string; password: string }) => unknown>(signupSource.trim().replace(/;$/, ''));
  const job = { origin: location.origin, address: 'ada+shop-k7@posta.example', password: 'Uzun-Parola-9' };
  const values = (...ids: string[]) => ids.map((id) => input(id).value);

  it('only looks when no address is given, and tells the shortest password length allowed', () => {
    document.body.innerHTML = '<form><input id="e" type="email"><input id="p" type="password" maxlength="16"><input id="r" type="password" maxlength="18"></form>';
    expect(signup({ ...job, address: '', password: '' })).toBe(16);
    expect(values('e', 'p', 'r')).toEqual(['', '', '']);
    document.body.innerHTML = '<form><input name="eposta" id="e"></form>';
    expect(signup({ ...job, address: '', password: '' })).toBe(0);
  });

  it('fills the address boxes and every new-password box of that form, nothing else', () => {
    document.body.innerHTML = '<form><input id="n" name="name"><input id="e" type="email"><input id="e2" name="email_confirm"><input id="p" type="password"><input id="r" type="password"></form><form><input id="o" type="email"></form>';
    expect(signup(job)).toBe('ok');
    expect(values('n', 'e', 'e2', 'p', 'r', 'o')).toEqual(['', job.address, job.address, job.password, job.password, '']);
    document.body.innerHTML = '<input id="e" type="email">';
    expect(signup(job)).toBe('mail_only');
  });

  it('stays out of a current-password box, another origin and a form without an address box', () => {
    document.body.innerHTML = '<form><input id="e" type="email"><input id="p" type="password" autocomplete="current-password"></form>';
    expect(signup(job)).toBe('mail_only');
    expect(input('p').value).toBe('');
    expect(signup({ ...job, origin: 'https://other.example' })).toBe('origin');
    document.body.innerHTML = '<input id="p" type="password">';
    expect(signup(job)).toBe('no_form');
    expect(input('p').value).toBe('');
  });
});
