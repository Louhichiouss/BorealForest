// Isolated local test target. Keep the frontend and API on the same hostname
// so the PHP SameSite=Lax session cookie works without relaxing cookie policy.
export const environment = {
  production: false,
  apiBaseUrl: 'http://localhost:8081/borealforest-api/'
};
