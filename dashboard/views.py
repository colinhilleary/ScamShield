from django.shortcuts import render

from accounts.decorators import role_required
from accounts.models import User

# Administrator user stories (handout #10-12). Add a `url` once a feature page exists.
STORIES = [
    {'number': 10, 'title': 'Monitor system performance (latency, failures)'},
    {'number': 11, 'title': 'Manually clear or reload the chatbot\'s knowledge base'},
    {'number': 12, 'title': 'View basic usage logs (queries, timestamps, response times)'},
]


@role_required(User.Role.ADMINISTRATOR)
def index(request):
    return render(request, 'dashboard/index.html', {'stories': STORIES})
