export const antigravity = {
  block: (reason: string) => ({
    terminationBehavior: 'terminate',
    injectSteps: [{ errorMessage: { userMessage: reason } }],
  }),
};
