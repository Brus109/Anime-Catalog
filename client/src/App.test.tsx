import {
  clearStoredAuthUser,
  getStoredAuthUser,
  setStoredAuthUser
} from './utils/authStorage';

test('stores and clears the authenticated user', () => {
  setStoredAuthUser({ id: 'user-1', email: 'user@example.com' });

  expect(getStoredAuthUser()).toEqual({
    id: 'user-1',
    email: 'user@example.com'
  });

  clearStoredAuthUser();
  expect(getStoredAuthUser()).toBeNull();
});

test('removes malformed auth data instead of crashing', () => {
  localStorage.setItem('animerep.auth_user', '{invalid');

  expect(getStoredAuthUser()).toBeNull();
  expect(localStorage.getItem('animerep.auth_user')).toBeNull();
});
