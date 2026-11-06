from django.shortcuts import render

from accounts.decorators import role_required
from accounts.models import User

# Developer user stories (handout #5-9). Add a `url` once a feature page exists.
STORIES = [
    {'number': 5, 'title': 'Define and update the dataset used by the RAG system'},
    {'number': 6, 'title': 'Ingest data using at least two distinct methods'},
    {'number': 7, 'title': 'Clean and preprocess data before ingestion'},
    {'number': 8, 'title': 'Select or construct prompts dynamically by question type'},
    {'number': 9, 'title': 'Test response accuracy against known questions'},
]


@role_required(User.Role.DEVELOPER)
def index(request):
    return render(request, 'devtools/index.html', {'stories': STORIES})
