from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from accounts.models import User

DEMO_USERS = [
    ('demo_enduser', User.Role.END_USER),
    ('demo_developer', User.Role.DEVELOPER),
    ('demo_admin', User.Role.ADMINISTRATOR),
]


class Command(BaseCommand):
    help = 'Create one demo user per role for local development (DEBUG only).'

    def add_arguments(self, parser):
        parser.add_argument('--password', default='demo-pass-123',
                            help='Password for the demo users (local development only).')

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError('Refusing to create demo users while DEBUG is off.')

        for username, role in DEMO_USERS:
            user, created = User.objects.get_or_create(username=username, defaults={'role': role})
            if created:
                user.set_password(options['password'])
                user.save()
            self.stdout.write(f"{'Created' if created else 'Exists '}  {username} ({role.label})")
