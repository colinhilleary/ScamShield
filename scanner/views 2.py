from django.shortcuts import render

from .forms import ScanForm
from .services import analyze_text


def index(request):
    result = None
    if request.method == 'POST':
        form = ScanForm(request.POST)
        if form.is_valid():
            result = analyze_text(form.cleaned_data['text'])
    else:
        form = ScanForm()
    return render(request, 'scanner/index.html', {'form': form, 'result': result})
