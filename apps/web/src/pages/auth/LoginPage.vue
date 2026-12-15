<script setup lang="ts">
import { AreaButton, AreaTextField } from '@area/ui';
import { useMutation } from '@tanstack/vue-query';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { api, ApiError, unwrap } from '../../api/client';
import GoogleSignIn from '../../components/GoogleSignIn.vue';
import ResendConfirmation from '../../components/ResendConfirmation.vue';
import AuthLayout from '../../layouts/AuthLayout.vue';
import { safeRedirect } from '../../router/redirect';
import { useSessionStore } from '../../stores/session';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const session = useSessionStore();

/**
 * A failed Google sign-in comes back here with `?error=<code>` (#126): read once, then dropped
 * from the address so a reload does not show it again.
 */
const googleError = ref<string>();
if (typeof route.query.error === 'string') {
  googleError.value = route.query.error;
  const rest = { ...route.query };
  delete rest.error;
  void router.replace({ query: rest });
}
const GOOGLE_ERRORS: Record<string, string> = {
  google_unavailable: 'auth.google.unavailable',
  account_not_linked: 'auth.google.notLinked',
  access_denied: 'auth.google.cancelled',
};
const googleErrorText = computed(() =>
  googleError.value ? t(GOOGLE_ERRORS[googleError.value] ?? 'auth.google.failed') : undefined,
);

const identifier = ref('');
const password = ref('');

const login = useMutation({
  mutationFn: () =>
    unwrap(
      api.POST('/api/auth/login', {
        body: { identifier: identifier.value.trim(), password: password.value, client: 'web' },
      }),
    ),
  onMutate: () => (googleError.value = undefined),
  onSuccess: async ({ user }) => {
    session.user = user;
    session.checked = true;
    await router.replace(safeRedirect(route.query.redirect));
  },
});

const code = computed(() => {
  const error = login.error.value;
  return error ? (error instanceof ApiError ? error.code : 'unknown') : undefined;
});
const errorText = computed(() => {
  if (!code.value || code.value === 'email_not_confirmed') return undefined;
  if (code.value === 'invalid_credentials') return t('auth.login.invalid');
  if (code.value === 'too_many_requests') return t('auth.errors.tooMany');
  return t('auth.errors.generic');
});
/** The resend needs an address: use the identifier when it is one. */
const knownEmail = computed(() =>
  identifier.value.includes('@') ? identifier.value.trim() : undefined,
);

function submit() {
  if (identifier.value.trim() && password.value) login.mutate();
}
</script>

<template>
  <AuthLayout :title="t('auth.login.title')">
    <div
      v-if="code === 'email_not_confirmed'"
      role="alert"
      class="flex flex-col gap-2 rounded-medium bg-secondary-container px-4 py-3 text-body-medium text-on-secondary-container"
    >
      <p>{{ t('auth.login.notConfirmed') }}</p>
      <ResendConfirmation :email="knownEmail" />
    </div>
    <p
      v-else-if="errorText ?? googleErrorText"
      role="alert"
      class="rounded-medium bg-error-container px-4 py-3 text-body-medium text-on-error-container"
    >
      {{ errorText ?? googleErrorText }}
    </p>
    <GoogleSignIn />
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <AreaTextField
        v-model="identifier"
        required
        autocomplete="username"
        :label="t('auth.fields.identifier.label')"
      />
      <AreaTextField
        v-model="password"
        type="password"
        required
        autocomplete="current-password"
        :label="t('auth.fields.password.label')"
      />
      <div class="flex flex-wrap-reverse items-center justify-between gap-2">
        <RouterLink
          :to="{
            name: 'register',
            query: route.query.redirect ? { redirect: route.query.redirect } : {},
          }"
          class="state-layer inline-flex h-10 items-center rounded-full px-3 text-label-large text-primary"
        >
          {{ t('auth.login.toRegister') }}
        </RouterLink>
        <AreaButton type="submit" :disabled="login.isPending.value">
          {{ t('auth.login.submit') }}
        </AreaButton>
      </div>
    </form>
  </AuthLayout>
</template>
