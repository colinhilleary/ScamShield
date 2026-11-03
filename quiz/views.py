from django.shortcuts import render

from .models import Question


def index(request):
    questions = list(Question.objects.all())

    if request.method != 'POST':
        return render(request, 'quiz/index.html', {'questions': questions})

    results = []
    score = 0
    for q in questions:
        answer = request.POST.get(f'q{q.id}')
        answered = answer in ('scam', 'legit')
        correct = answered and (answer == 'scam') == q.is_scam
        score += correct
        results.append({'question': q, 'answer': answer, 'answered': answered, 'correct': correct})

    return render(request, 'quiz/results.html', {
        'results': results,
        'score': score,
        'total': len(questions),
    })
