from app.main import app


def test_only_profile_review_routes_are_registered():
    paths = app.openapi()["paths"]
    assert {
        path: set(methods)
        for path, methods in paths.items()
        if path.startswith(("/reviews", "/api/reviews"))
    } == {
        "/api/reviews/{user_id}/ratings": {"get"},
        "/api/reviews/{user_id}": {"get", "post"},
    }
