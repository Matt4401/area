/** Story copy in both languages. Apps pass these strings through vue-i18n. */
export const messages = {
  en: {
    save: 'Save',
    cancel: 'Cancel',
    email: 'Email address',
    emailHelp: 'We send a confirmation link.',
    emailError: 'This address is already registered.',
    remember: 'Remember me',
    enable: 'Enable workflow',
    service: 'Service',
    choose: 'Choose a service',
    triggerKey: 'Trigger key',
    noMatch: 'No matching key',
    showKeys: 'Show keys',
    deleteTitle: 'Delete this workflow?',
    deleteBody: 'Its run history is deleted too. This cannot be undone.',
    delete: 'Delete',
    close: 'Close',
  },
  fr: {
    save: 'Enregistrer',
    cancel: 'Annuler',
    email: 'Adresse e-mail',
    emailHelp: 'Nous envoyons un lien de confirmation.',
    emailError: 'Cette adresse est déjà enregistrée.',
    remember: 'Se souvenir de moi',
    enable: 'Activer le workflow',
    service: 'Service',
    choose: 'Choisir un service',
    triggerKey: 'Clé du déclencheur',
    noMatch: 'Aucune clé ne correspond',
    showKeys: 'Afficher les clés',
    deleteTitle: 'Supprimer ce workflow ?',
    deleteBody: 'Son historique d’exécution est aussi supprimé. Action définitive.',
    delete: 'Supprimer',
    close: 'Fermer',
  },
} as const;

export type Messages = Record<keyof (typeof messages)['en'], string>;

export const services = [
  { value: 'github', label: 'GitHub' },
  { value: 'discord', label: 'Discord' },
  { value: 'gmail', label: 'Gmail' },
  { value: 'timer', label: 'Timer', disabled: true },
];
