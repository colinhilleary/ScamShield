from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """Site user. `role` maps to the three user types in the project's user stories."""

    class Role(models.TextChoices):
        END_USER = 'end_user', 'End User'
        DEVELOPER = 'developer', 'Developer'
        ADMINISTRATOR = 'administrator', 'Administrator'

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.END_USER)

    def save(self, *args, **kwargs):
        # Superusers (e.g. from `createsuperuser`) are always administrators.
        if self.is_superuser:
            self.role = self.Role.ADMINISTRATOR
        super().save(*args, **kwargs)

    @property
    def is_end_user(self):
        return self.role == self.Role.END_USER

    @property
    def is_developer(self):
        return self.role == self.Role.DEVELOPER

    @property
    def is_administrator(self):
        return self.role == self.Role.ADMINISTRATOR
