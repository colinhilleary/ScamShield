from django.db import models


class Question(models.Model):
    scenario = models.TextField(help_text='The message or situation shown to the user.')
    is_scam = models.BooleanField(help_text='True if the scenario is a scam.')
    explanation = models.TextField(help_text='Why it is (or is not) a scam.')
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return self.scenario[:60]
