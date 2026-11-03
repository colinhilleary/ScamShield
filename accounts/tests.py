from io import StringIO

from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings
from django.urls import reverse

from .models import User


def make_user(role, username=None):
    return User.objects.create_user(username=username or role, password='pass-12345-x', role=role)


class RoleModelTests(TestCase):
    def test_default_role_is_end_user(self):
        user = User.objects.create_user('someone', password='pass-12345-x')
        self.assertTrue(user.is_end_user)
        self.assertFalse(user.is_developer or user.is_administrator)

    def test_superuser_is_administrator(self):
        admin = User.objects.create_superuser('root', password='pass-12345-x')
        self.assertTrue(admin.is_administrator)


class SignupTests(TestCase):
    def test_signup_creates_end_user_and_logs_in(self):
        resp = self.client.post(reverse('accounts:signup'), {
            'username': 'newperson', 'email': 'n@example.com',
            'password1': 'a-strong-pass-77', 'password2': 'a-strong-pass-77',
        })
        self.assertRedirects(resp, reverse('chat:index'))
        user = User.objects.get(username='newperson')
        self.assertEqual(user.role, User.Role.END_USER)
        self.assertEqual(int(self.client.session['_auth_user_id']), user.pk)

    def test_signup_cannot_choose_a_role(self):
        self.client.post(reverse('accounts:signup'), {
            'username': 'sneaky', 'password1': 'a-strong-pass-77', 'password2': 'a-strong-pass-77',
            'role': User.Role.ADMINISTRATOR,
        })
        self.assertEqual(User.objects.get(username='sneaky').role, User.Role.END_USER)


class LoginLogoutTests(TestCase):
    def test_login_and_logout(self):
        make_user(User.Role.END_USER, 'alice')
        self.assertTrue(self.client.login(username='alice', password='pass-12345-x'))
        resp = self.client.post(reverse('accounts:logout'))
        self.assertRedirects(resp, reverse('chat:index'))
        self.assertNotIn('_auth_user_id', self.client.session)


class RoleAccessTests(TestCase):
    def setUp(self):
        self.end_user = make_user(User.Role.END_USER)
        self.developer = make_user(User.Role.DEVELOPER)
        self.admin = make_user(User.Role.ADMINISTRATOR)

    def test_public_pages_need_no_login(self):
        for name in ('chat:index', 'scanner:index', 'quiz:index'):
            self.assertEqual(self.client.get(reverse(name)).status_code, 200)

    def test_anonymous_redirected_to_login(self):
        for name in ('devtools:index', 'dashboard:index'):
            url = reverse(name)
            self.assertRedirects(self.client.get(url), f"{reverse('accounts:login')}?next={url}")

    def test_end_user_forbidden_from_staff_pages(self):
        self.client.force_login(self.end_user)
        self.assertEqual(self.client.get(reverse('devtools:index')).status_code, 403)
        self.assertEqual(self.client.get(reverse('dashboard:index')).status_code, 403)

    def test_developer_access(self):
        self.client.force_login(self.developer)
        self.assertEqual(self.client.get(reverse('devtools:index')).status_code, 200)
        self.assertEqual(self.client.get(reverse('dashboard:index')).status_code, 403)

    def test_administrator_access(self):
        self.client.force_login(self.admin)
        self.assertEqual(self.client.get(reverse('dashboard:index')).status_code, 200)
        self.assertEqual(self.client.get(reverse('devtools:index')).status_code, 403)

    def test_nav_shows_links_for_role_only(self):
        self.client.force_login(self.developer)
        resp = self.client.get(reverse('chat:index'))
        self.assertContains(resp, reverse('devtools:index'))
        self.assertNotContains(resp, reverse('dashboard:index'))


class DemoUsersCommandTests(TestCase):
    @override_settings(DEBUG=True)
    def test_creates_one_user_per_role(self):
        call_command('create_demo_users', stdout=StringIO())
        self.assertEqual(
            set(User.objects.values_list('role', flat=True)),
            {User.Role.END_USER, User.Role.DEVELOPER, User.Role.ADMINISTRATOR},
        )

    @override_settings(DEBUG=False)
    def test_refuses_when_debug_off(self):
        with self.assertRaises(CommandError):
            call_command('create_demo_users', stdout=StringIO())
