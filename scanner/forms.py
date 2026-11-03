from django import forms


class ScanForm(forms.Form):
    text = forms.CharField(
        label='Paste the email, text message, or letter here',
        max_length=10000,
        widget=forms.Textarea(attrs={'placeholder': 'Paste the message here…'}),
    )
