module Editor exposing (suite)

import Expect
import LineEditor
import Test exposing (Test, describe, test)


suite : Test
suite =
    let
        fresh : LineEditor.Editor
        fresh =
            LineEditor.init { limit = 64, historyLimit = 32 }

        edited : LineEditor.Editor
        edited =
            Tuple.first (LineEditor.feed "82 2\u{001B}[" fresh)
    in
    describe "Editing arguments in the plot terminal"
        [ test "Backspace before Enter passes the corrected pair to the plot" <|
            \_ -> LineEditor.feed "8 12\u{0008}5\u{000D}" fresh |> Tuple.second |> Expect.equal [ "8 15" ]
        , test "a split left arrow inserts before the last digit" <|
            \_ -> LineEditor.feed "D8\u{000D}" edited |> Tuple.second |> Expect.equal [ "82 82" ]
        , test "a pasted digit goes to the cursor and never submits" <|
            \_ ->
                LineEditor.feed "D" edited
                    |> Tuple.first
                    |> LineEditor.paste "8"
                    |> LineEditor.snapshot
                    |> Expect.equal { text = "82 82", cursor = 4 }
        , test "Delete and Backspace respect both ends of the editable line" <|
            \_ ->
                LineEditor.feed "14 95\u{001B}[H\u{0008}\u{001B}[3~\u{001B}[F\u{001B}[3~\u{0008}\u{000D}" fresh
                    |> Tuple.second
                    |> Expect.equal [ "4 9" ]
        , test "the two-cell prompt counts toward wrapping" <|
            \_ ->
                LineEditor.feed "12345678" fresh
                    |> Tuple.first
                    |> LineEditor.position { columns = 10, prefix = 2 }
                    |> Expect.equal { row = 1, column = 0 }
        , test "history restores the draft and its insertion position" <|
            \_ ->
                LineEditor.feed "3 4\u{000D}8 5\u{001B}[D\u{001B}[A\u{001B}[B" fresh
                    |> Tuple.first
                    |> LineEditor.snapshot
                    |> Expect.equal { text = "8 5", cursor = 2 }
        ]
