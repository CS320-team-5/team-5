from unittest.mock import MagicMock

from app.repositories import review_repository as repo


def test_create_uses_author_deriving_rpc():
    db = MagicMock()
    db.rpc.return_value.execute.return_value.data = [{"reviewid": 2}]
    assert repo.create_review(db, 8, 4, "ok") == {"reviewid": 2}
    db.rpc.assert_called_once_with("batch2a_create_review", {
        "p_targetuserid": 8, "p_rating": 4, "p_commentbody": "ok"
    })
    db.table.assert_not_called()


def test_public_reviews_require_target_and_order_newest_first():
    db = MagicMock()
    query = db.table.return_value.select.return_value
    query.eq.return_value.order.return_value.order.return_value.execute.return_value.data = []
    assert repo.list_reviews_for_target(db, 10) == []
    db.table.assert_called_once_with("review")
    query.eq.assert_called_once_with("targetuserid", 10)
    query.eq.return_value.order.assert_any_call("created_at", desc=True)
    query.eq.return_value.order.return_value.order.assert_called_once_with("reviewid", desc=True)


def test_update_returns_first_row_using_only_review_id():
    db = MagicMock()
    db.table.return_value.update.return_value.eq.return_value.select.return_value.execute.return_value.data = [{"reviewid": 12}]
    assert repo.update_review(db, 12, {"rating": 3}) == {"reviewid": 12}
    db.table.return_value.update.assert_called_once_with({"rating": 3})


def test_delete_returns_whether_rls_allowed_deletion():
    db = MagicMock()
    db.table.return_value.delete.return_value.eq.return_value.select.return_value.execute.return_value.data = []
    assert repo.delete_review(db, 12) is False
