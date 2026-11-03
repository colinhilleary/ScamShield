from django.contrib import admin
from django.urls import include, path
from django.views.generic import RedirectView

urlpatterns = [
    path('admin/', admin.site.urls),
    path('', RedirectView.as_view(pattern_name='chat:index', permanent=False)),
    path('accounts/', include('accounts.urls')),
    path('chat/', include('chat.urls')),
    path('scan/', include('scanner.urls')),
    path('quiz/', include('quiz.urls')),
    path('dev/', include('devtools.urls')),
    path('dashboard/', include('dashboard.urls')),
]
