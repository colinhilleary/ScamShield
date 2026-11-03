from django.contrib.auth.forms import UserCreationForm

from .models import User


class SignupForm(UserCreationForm):
    """Public sign-up. Always creates an End User; Developers and Administrators
    are assigned by an administrator (see the Django admin or `create_demo_users`)."""

    class Meta(UserCreationForm.Meta):
        model = User
        fields = ('username', 'email')
