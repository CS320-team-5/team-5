from app.main import app


def test_review_routes_remain_disabled_in_the_application():
    assert not any(
        path.startswith("/reviews")
        for path in app.openapi()["paths"]
    )
