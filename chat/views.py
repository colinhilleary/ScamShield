import json

from django.http import JsonResponse
from django.shortcuts import render
from django.views.decorators.http import require_POST

from .services import get_chat_reply

MAX_MESSAGE_LENGTH = 2000


def index(request):
    return render(request, 'chat/index.html')


@require_POST
def send(request):
    try:
        message = json.loads(request.body).get('message', '').strip()
    except (json.JSONDecodeError, AttributeError):
        return JsonResponse({'error': 'Invalid request.'}, status=400)

    if not message:
        return JsonResponse({'error': 'Please type a message.'}, status=400)
    if len(message) > MAX_MESSAGE_LENGTH:
        return JsonResponse({'error': 'That message is too long.'}, status=400)

    return JsonResponse({'reply': get_chat_reply(message)})
