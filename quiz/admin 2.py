from django.contrib import admin

from .models import Question


@admin.register(Question)
class QuestionAdmin(admin.ModelAdmin):
    list_display = ('scenario', 'is_scam', 'order')
    list_editable = ('order',)
