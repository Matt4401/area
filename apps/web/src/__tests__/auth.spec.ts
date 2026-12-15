import { screen, waitFor } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, type Mock } from 'vitest';
import { axe } from 'vitest-axe';
import { ADA, json, problem, renderApp, signedOut } from './render-app';

const audit = () => axe(document.body, { rules: { 'color-contrast': { enabled: false } } });
/** JSON body of the first call to `path`, or undefined when there was none. */
const bodyOf = async (fetch: Mock<(request: Request) => Promise<Response>>, path: string) => {
  const call = fetch.mock.calls.find(([request]) => new URL(request.url).pathname === path);
  return call ? ((await call[0].clone().json()) as Record<string, unknown>) : undefined;
};

describe('login', () => {
  it('signs in with the keyboard and goes where the user wanted', async () => {
    const user = userEvent.setup();
    const { router, fetch } = await renderApp({
      path: '/login?redirect=/runs',
      backend: {
        ...signedOut,
        'POST /api/auth/login': () => json(200, { user: ADA }),
      },
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to AREA' })).toBeVisible();
    expect(await audit()).toHaveNoViolations();

    await user.click(screen.getByLabelText('Email or username', { exact: false }));
    await user.keyboard('ada');
    await user.tab();
    await user.keyboard('correct horse{Enter}');

    await waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/runs'));
    expect(await bodyOf(fetch, '/api/auth/login')).toEqual({
      identifier: 'ada',
      password: 'correct horse',
      client: 'web',
    });
  });

  it('shows one message for wrong credentials', async () => {
    const user = userEvent.setup();
    await renderApp({
      path: '/login',
      backend: { ...signedOut, 'POST /api/auth/login': () => problem(401, 'invalid_credentials') },
    });
    await user.type(await screen.findByLabelText('Email or username', { exact: false }), 'ada');
    await user.type(screen.getByLabelText('Password', { exact: false }), 'nope{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Wrong email, username or password.',
    );
  });

  it('offers a new link to an unconfirmed user, asking the address when needed', async () => {
    const user = userEvent.setup();
    const { fetch } = await renderApp({
      path: '/login',
      backend: {
        ...signedOut,
        'POST /api/auth/login': () => problem(403, 'email_not_confirmed'),
        'POST /api/auth/confirm/resend': () => json(202),
      },
    });
    await user.type(await screen.findByLabelText('Email or username', { exact: false }), 'ada');
    await user.type(screen.getByLabelText('Password', { exact: false }), 'correct horse{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Confirm your email address first.');

    // A username is not an address: the resend asks for one.
    await user.type(screen.getByRole('textbox', { name: 'Email' }), 'ada@area.test');
    await user.click(screen.getByRole('button', { name: 'Send a new link' }));
    expect(await screen.findByRole('status')).toHaveTextContent('a new link is on its way');
    expect(await bodyOf(fetch, '/api/auth/confirm/resend')).toEqual({ email: 'ada@area.test' });
  });
});

describe('Google sign-in', () => {
  it('starts at core with the page the user wanted, on login and register', async () => {
    await renderApp({ path: '/login?redirect=/services', backend: signedOut });
    const link = await screen.findByRole('link', { name: 'Continue with Google' });
    expect(link).toHaveAttribute('href', '/api/auth/google/start?redirect=%2Fservices');
    expect(await audit()).toHaveNoViolations();
  });

  it('never forwards a redirect to another origin', async () => {
    await renderApp({ path: '/register?redirect=//evil.test', backend: signedOut });
    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toHaveAttribute(
      'href',
      '/api/auth/google/start?redirect=%2Fworkflows',
    );
  });

  it.each([
    ['account_not_linked', 'is not confirmed yet'],
    ['access_denied', 'Google sign-in was cancelled.'],
    ['google_unavailable', 'not available on this server'],
    ['state_mismatch', 'Google sign-in did not work. Try again.'],
  ])('explains a failed sign-in (%s), then drops it from the address', async (code, text) => {
    const { router } = await renderApp({
      path: `/login?error=${code}&redirect=/runs`,
      backend: signedOut,
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    await waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/login?redirect=/runs'));
  });
});

describe('register', () => {
  it('checks the fields before sending, and focuses the first wrong one', async () => {
    const user = userEvent.setup();
    const { fetch } = await renderApp({ path: '/register', backend: signedOut });
    await user.type(await screen.findByLabelText('Username', { exact: false }), 'a!');
    await user.type(screen.getByLabelText('Email', { exact: false }), 'ada@area.test');
    await user.type(screen.getByLabelText('Password', { exact: false }), 'short');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    const username = screen.getByLabelText('Username', { exact: false });
    expect(username).toHaveFocus();
    expect(username).toHaveAccessibleDescription(
      'Use 3 to 30 characters: letters, digits, _ and .',
    );
    expect(screen.getByLabelText('Password', { exact: false })).toHaveAccessibleDescription(
      'Use 8 to 128 characters.',
    );
    expect(screen.getByLabelText('Email', { exact: false })).not.toHaveAttribute('aria-invalid');
    expect(fetch.mock.calls.some(([r]) => r.method === 'POST')).toBe(false);
    expect(await audit()).toHaveNoViolations();
  });

  it('shows a taken username on its field', async () => {
    const user = userEvent.setup();
    await renderApp({
      path: '/register',
      backend: { ...signedOut, 'POST /api/auth/register': () => problem(409, 'username_taken') },
    });
    await user.type(await screen.findByLabelText('Username', { exact: false }), 'ada');
    await user.type(screen.getByLabelText('Email', { exact: false }), 'ada@area.test');
    await user.type(screen.getByLabelText('Password', { exact: false }), 'correct horse{Enter}');
    await waitFor(() => expect(screen.getByLabelText('Username', { exact: false })).toHaveFocus());
    expect(screen.getByLabelText('Username', { exact: false })).toHaveAccessibleDescription(
      'This username is taken.',
    );
  });

  it('registers in the UI language, then says to check the inbox without the address in the URL', async () => {
    const user = userEvent.setup();
    const { router, fetch } = await renderApp({
      path: '/register',
      locale: 'fr',
      backend: { ...signedOut, 'POST /api/auth/register': () => json(202) },
    });
    await user.type(await screen.findByLabelText("Nom d'utilisateur", { exact: false }), 'ada');
    await user.type(screen.getByLabelText('E-mail', { exact: false }), 'ada@area.test');
    await user.type(
      screen.getByLabelText('Mot de passe', { exact: false }),
      'correct horse{Enter}',
    );

    expect(
      await screen.findByRole('heading', { name: 'Consultez votre boîte de réception' }),
    ).toBeVisible();
    expect(screen.getByText(/ada@area\.test peut être utilisée/)).toBeVisible();
    expect(router.currentRoute.value.fullPath).toBe('/register/sent');
    expect(await bodyOf(fetch, '/api/auth/register')).toEqual({
      username: 'ada',
      email: 'ada@area.test',
      password: 'correct horse',
      locale: 'fr',
    });
  });
});

describe('confirm', () => {
  it('confirms only when the button is pressed', async () => {
    const user = userEvent.setup();
    const { fetch } = await renderApp({
      path: '/confirm?token=tok_123',
      backend: { ...signedOut, 'POST /api/auth/confirm': () => json(204) },
    });
    const button = await screen.findByRole('button', { name: 'Confirm my account' });
    expect(await bodyOf(fetch, '/api/auth/confirm')).toBeUndefined();
    expect(await audit()).toHaveNoViolations();

    await user.click(button);
    expect(await screen.findByRole('heading', { name: 'Account confirmed' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(await bodyOf(fetch, '/api/auth/confirm')).toEqual({ token: 'tok_123' });
  });

  it('offers a new link when the link has expired', async () => {
    const user = userEvent.setup();
    await renderApp({
      path: '/confirm?token=old',
      backend: {
        ...signedOut,
        'POST /api/auth/confirm': () => problem(400, 'confirmation_expired'),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Confirm my account' }));
    expect(await screen.findByRole('heading', { name: 'This link has expired' })).toBeVisible();
    expect(screen.getByLabelText('Email', { exact: false })).toBeVisible();
  });

  it('treats a link without a token as invalid', async () => {
    await renderApp({ path: '/confirm', backend: signedOut });
    expect(await screen.findByRole('heading', { name: 'This link is not valid' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Confirm my account' })).toBeNull();
  });
});
